import { join } from "node:path";
import { discoverExtractors, loadExtractor, makeBundle, writeBundle } from "./extractors";

const directory = join(import.meta.dir, "../extractors");
const output = join(import.meta.dir, "../bundles");
const slugs = await discoverExtractors(directory);
const sites = await Promise.all(slugs.map((slug) => loadExtractor(join(directory, slug))));
const bundle = makeBundle(sites);

await writeBundle(output, "sfw-sites.json", bundle);
const deckConfig = Bun.file(new URL("../.deck-url.local", import.meta.url));
const deckUrl = await deckConfig.exists() ? (await deckConfig.text()).trim() : "";
const localBundle = deckUrl && bundle.Reddit ? {
  ...bundle,
  Reddit: {
    ...bundle.Reddit,
    script: bundle.Reddit.script.replace('/* __DECK_URL__ */ ""', () => JSON.stringify(deckUrl)),
  },
} : bundle;
await writeBundle(output, "sfw-sites.local.json", localBundle);
