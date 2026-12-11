import { join } from "node:path";
import { inlineSharedScripts, loadExtractor, makeBundle, slugPattern, validateHost, writeBundle } from "./extractors";

function fields(value: unknown, label: string, allowed?: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  const object = value as Record<string, unknown>;
  for (const key of Object.keys(object)) {
    if (allowed && !allowed.includes(key)) throw new Error(`Unknown setting ${label}.${key}`);
  }
  return object;
}

function strings(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every(entry => typeof entry === "string")) {
    throw new Error(`${label} must be a list of strings`);
  }
  return value;
}

export async function buildLocalBundles(
  directory: string,
  output: string,
  slugs: string[],
  prepareScript: (slug: string, script: string) => string | Promise<string> = (_slug, script) => script,
) {
  const args = Bun.argv.slice(2);
  if (args.length === 1 && args[0] === "--default") return false;
  if (args.length && (args.length !== 2 || args[0] !== "--config" || !args[1])) {
    throw new Error("Usage: bun tools/build-sites.ts [--config path/to/bundles.json | --default]");
  }
  const file = Bun.file(args[1] ?? join(directory, "../tmp/bundles.json"));
  if (!args.length && !await file.exists()) return false;
  const config = fields(await file.json(), "config", ["bundles"]);
  const bundles = Object.entries(fields(config.bundles, "bundles"));
  if (!bundles.length) throw new Error("Declare at least one bundle");

  const builds = await Promise.all(bundles.map(async ([name, value]) => {
    if (!slugPattern.test(name)) throw new Error(`Invalid bundle name: ${name}`);
    const bundle = fields(value, name, ["include", "exclude", "deck", "hosts"]);
    const include = bundle.include === undefined ? slugs : strings(bundle.include, `${name}.include`);
    const exclude = new Set(bundle.exclude === undefined ? [] : strings(bundle.exclude, `${name}.exclude`));
    const deck = fields(bundle.deck ?? {}, `${name}.deck`);
    const hosts = fields(bundle.hosts ?? {}, `${name}.hosts`);
    for (const slug of [...include, ...exclude, ...Object.keys(deck), ...Object.keys(hosts)]) {
      if (!slugs.includes(slug)) throw new Error(`${name}: unknown extractor ${slug}`);
    }
    const selected = new Set(include.filter(slug => !exclude.has(slug)));
    for (const slug of [...Object.keys(deck), ...Object.keys(hosts)]) {
      if (!selected.has(slug)) throw new Error(`${name}: settings for excluded extractor ${slug}`);
    }
    const sites = await Promise.all([...selected].map(async slug => {
      let url = "";
      let libraryId = "";
      if (Object.hasOwn(deck, slug)) {
        const settings = fields(deck[slug], `${name}.deck.${slug}`, ["url", "libraryId"]);
        const parsed = typeof settings.url === "string" ? URL.parse(settings.url) : null;
        if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password ||
            parsed.search || parsed.hash || typeof settings.libraryId !== "string" ||
            !/^[a-zA-Z0-9_-]{1,64}$/.test(settings.libraryId)) {
          throw new Error(`${name}.deck.${slug} requires an HTTP(S) URL and a valid library ID`);
        }
        url = parsed.href;
        libraryId = settings.libraryId;
      }
      const inline = inlineSharedScripts(url, libraryId);
      const site = await loadExtractor(join(directory, slug), async script => {
        if (url && !script.includes("/* __DECK_HELPER__ */")) {
          throw new Error("Deck settings require the __DECK_HELPER__ marker");
        }
        return inline(await prepareScript(slug, script));
      });
      if (Object.hasOwn(hosts, slug)) {
        const override = strings(hosts[slug], `${name}.hosts.${slug}`);
        if (!override.length) throw new Error(`${name}.hosts.${slug} requires at least one host`);
        override.forEach(validateHost);
        site.hosts = override;
      }
      return site;
    }));
    return { name, sites: makeBundle(sites) };
  }));
  for (const { name, sites } of builds) await writeBundle(output, `${name}.local.json`, sites);
  return true;
}
