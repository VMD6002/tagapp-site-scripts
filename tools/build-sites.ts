import { join } from "node:path";
import { discoverExtractors, inlineSharedScripts, loadExtractor, makeBundle, writeBundle } from "./extractors";

const directory = join(import.meta.dir, "../extractors");
const output = join(import.meta.dir, "../bundles");
const slugs = await discoverExtractors(directory);
const inline = inlineSharedScripts();
const sites = await Promise.all(slugs.map((slug) => loadExtractor(join(directory, slug), inline)));

await writeBundle(output, "sfw-sites.json", makeBundle(sites));
