import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SiteDataSchema, type SiteData } from "../../TagApp7.0/packages/utils/src/types";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const hooks = ["beforeAdd", "afterAdd", "beforeUpdate", "afterUpdate", "beforeRemove", "afterRemove"] as const;
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function inlineSharedScripts(deckUrl: string, libraryId = "") {
  return async (script: string) => {
    const shared = [
      ["/* __DECK_HELPER__ */", "deck-helper.js"],
    ] as const;
    for (const [marker, file] of shared) {
      if (!script.includes(marker)) continue;
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      script = script.replace(marker, () =>
        source.replace('"__TAGAPP_DECK_URL__"', () => JSON.stringify(deckUrl.trim().replace(/\/+$/, "")))
          .replace('"__TAGAPP_DECK_LIBRARY_ID__"', () => JSON.stringify(libraryId.trim())),
      );
    }
    return script;
  };
}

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

    const site = SiteDataSchema.parse({ ...metadata, script, scriptUrl: undefined });
    delete site.scriptUrl;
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
  const names = new Set<string>();
  const hosts = new Map<string, string>();
  for (const site of sites) {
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

export async function writeBundle(directory: string, filename: string, sites: Record<string, SiteData>) {
  await mkdir(directory, { recursive: true });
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
