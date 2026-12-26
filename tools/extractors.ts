import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { siteScriptHash } from "../../TagApp7.0/packages/utils/src/site";
import { SiteDataSchema, type SiteData } from "../../TagApp7.0/packages/utils/src/types";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const hooks = ["beforeAdd", "afterAdd", "beforeUpdate", "afterUpdate", "beforeRemove", "afterRemove"] as const;
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateHost(host: string) {
  if (!host || new URL(`http://${host}/`).host !== host || host.includes("*")) {
    throw new Error(`Invalid exact host: ${host}`);
  }
}

export async function discoverExtractors(directory: string) {
  const entries = await readdir(directory, { withFileTypes: true });
  const slugs: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    if (!slugPattern.test(entry.name) || !(await stat(path)).isDirectory()) {
      throw new Error(`Invalid extractor directory: ${path}`);
    }
    slugs.push(entry.name);
  }
  if (!slugs.length) throw new Error(`No extractors found in ${directory}`);
  return slugs.sort();
}

export async function loadExtractor(
  directory: string,
  transform: (source: string) => string | Promise<string> = (source) => source,
): Promise<SiteData> {
  try {
    const metadata = JSON.parse(await readFile(join(directory, "site.json"), "utf8"));
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      throw new Error("site.json must contain an object");
    }
    if (metadata.id !== basename(directory)) throw new Error("id must be the folder name");
    if (!metadata.version) throw new Error("Missing version");
    for (const field of ["user", "installed"]) {
      if (field in metadata) throw new Error(`${field} belongs to TagApp, not to site.json`);
    }
    const files = await readdir(directory);
    const scripts = files.filter((file) => /^script\.[\w.-]+\.js$/.test(file));
    if (scripts.length !== 1) throw new Error("Expected exactly one script.<label>.js");

    const script = await transform(await readFile(join(directory, scripts[0]), "utf8"));
    if (!script.trim()) throw new Error("Script is empty");
    new AsyncFunction("ctdls", "sh", script);

    for (const hook of hooks) {
      const file = `${hook}.js`;
      if (metadata[hook] !== undefined) throw new Error(`Use ${file} for the hook body`);
      if (files.includes(file)) {
        const body = await readFile(join(directory, file), "utf8");
        if (!body.trim()) throw new Error(`${file} is empty`);
        new AsyncFunction("data", "sh", body);
        metadata[hook] = body;
      } else if (metadata[`${hook}Enabled`]) {
        throw new Error(`Missing ${file} for enabled hook`);
      }
    }

    const site = SiteDataSchema.parse({ ...metadata, script });
    if (!site.name.trim() || site.name === "__proto__") throw new Error("Invalid site name");
    if (site.matchPatterns && (!site.matchPatterns.length ||
      site.matchPatterns.some((path) => !path.startsWith("/") || /\s/.test(path)))) {
      throw new Error("Omit matchPatterns or supply slash-prefixed patterns without whitespace");
    }
    for (const host of site.hosts) validateHost(host);
    if (site.download && !site.download.presets.some(({ label, value }) =>
      label === site.download?.defaultPreset.label && value === site.download.defaultPreset.value)) {
      throw new Error("Default download preset must be present in presets");
    }
    return site;
  } catch (error) {
    throw new Error(`${directory}: ${String(error)}`, { cause: error });
  }
}

export function makeBundle(sites: SiteData[]) {
  if (!sites.length) throw new Error("No sites to bundle");
  const ids = new Set<string>();
  const names = new Set<string>();
  const hosts = new Map<string, string>();
  for (const site of sites) {
    if (site.id && ids.has(site.id)) throw new Error(`Duplicate site id: ${site.id}`);
    if (site.id) ids.add(site.id);
    if (names.has(site.name)) throw new Error(`Duplicate site name: ${site.name}`);
    names.add(site.name);
    for (const host of site.hosts) {
      const owner = hosts.get(host);
      // TagApp chooses a site by exact host before checking path patterns.
      if (owner) throw new Error(`Conflicting host ${host}: ${owner} and ${site.name}`);
      hosts.set(host, site.name);
    }
  }
  return Object.fromEntries(sites.map((site) => [site.name, site]));
}

function git(directory: string, ...args: string[]) {
  const { success, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: directory });
  if (!success) throw new Error(`git ${args[0]} failed in ${directory}: ${stderr.toString().trim()}`);
  return stdout.toString();
}

function committedSites(directory: string, filename: string): SiteData[] {
  if (!git(directory, "ls-tree", "HEAD", "--", filename)) return [];
  return Object.values(JSON.parse(git(directory, "show", `HEAD:./${filename}`)));
}

/** Throws when a script differs from the committed bundle and its version is not higher. */
function checkVersions(directory: string, filename: string, sites: SiteData[]) {
  const committed = new Map(committedSites(directory, filename).map((site) => [site.id, site]));
  const contentHash = (site: SiteData) => siteScriptHash({ ...site, version: undefined });
  const errors = sites.flatMap((site) => {
    const old = committed.get(site.id);
    if (!old?.version || !site.version || contentHash(old) === contentHash(site)) return [];
    if (Bun.semver.order(site.version, old.version) > 0) return [];
    return `${site.id} changed: the committed version is ${old.version}, the new one is ${site.version}. Raise it in site.json.`;
  });
  if (errors.length) throw new Error(errors.join("\n"));
}

export async function writeBundle(directory: string, filename: string, sites: Record<string, SiteData>) {
  await mkdir(directory, { recursive: true });
  checkVersions(directory, filename, Object.values(sites));
  const output = join(directory, filename);
  const temporary = `${output}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(sites, null, 2) + "\n");
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Compiled ${Object.keys(sites).length} sites into ${output}`);
}
