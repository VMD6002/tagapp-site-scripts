import { buildLocalBundles } from "./local-bundles";
import { join } from "node:path";
import { discoverExtractors, inlineSharedScripts, loadExtractor, makeBundle, writeBundle } from "./extractors";

const directory = join(import.meta.dir, "../extractors");
const output = join(import.meta.dir, "../bundles");
const slugs = await discoverExtractors(directory);
if (await buildLocalBundles(directory, output, slugs)) process.exit(0);
const loadSites = (deckUrl: string, libraryId = "") =>
  Promise.all(slugs.map((slug) => loadExtractor(join(directory, slug), inlineSharedScripts(deckUrl, libraryId))));

await writeBundle(output, "sfw-sites.json", makeBundle(await loadSites("")));
const deckConfig = Bun.file(new URL("../.deck-url.local", import.meta.url));
const deckUrl = process.env.TAGAPP_DECK_URL ?? (await deckConfig.exists() ? await deckConfig.text() : "");
await writeBundle(output, "sfw-sites.local.json", makeBundle(await loadSites(deckUrl, process.env.TAGAPP_DECK_LIBRARY_ID)));
