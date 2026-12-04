// Usage: bun build-sites.ts
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { SiteDataSchema } from "../TagApp7.0/packages/utils/src/types";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const sites = Object.fromEntries(
  readdirSync(new URL(".", import.meta.url)).filter((file) => file.endsWith(".meta.json")).sort().map((file) => {
    const metadata = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
    const source = readFileSync(new URL(file.replace(/\.meta\.json$/, ".js"), import.meta.url), "utf8");
    new AsyncFunction("ctdls", "sh", source);
    const site = SiteDataSchema.parse({ ...metadata, script: source, scriptUrl: undefined });
    delete site.scriptUrl;
    return [site.name, site];
  }),
);

function writeBundle(filename: string, bundle: typeof sites) {
  const output = new URL(filename, import.meta.url);
  const temporary = new URL(`${filename}.${crypto.randomUUID()}.tmp`, import.meta.url);
  try {
    writeFileSync(temporary, JSON.stringify(bundle, null, 2) + "\n");
    renameSync(temporary, output);
  } finally {
    rmSync(temporary, { force: true });
  }
  console.log(`Compiled ${Object.keys(bundle).length} sites into ${output.pathname}`);
}

writeBundle("sfw-sites.json", sites);
const deckConfig = Bun.file(new URL(".deck-url.local", import.meta.url));
const deckUrl = await deckConfig.exists() ? (await deckConfig.text()).trim() : "";
const localBundle = deckUrl ? {
  ...sites,
  Reddit: {
    ...sites.Reddit,
    script: sites.Reddit.script.replace('/* __DECK_URL__ */ ""', () => JSON.stringify(deckUrl)),
  },
} : sites;
writeBundle("sfw-sites.local.json", localBundle);
