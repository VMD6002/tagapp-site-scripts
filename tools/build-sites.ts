import { join } from "node:path";
import { discoverExtractors, loadExtractor, makeBundle, writeBundle } from "./extractors";

const directory = join(import.meta.dir, "../extractors");
const output = join(import.meta.dir, "../bundles");
const slugs = await discoverExtractors(directory);
const sites = await Promise.all(slugs.map((slug) => loadExtractor(join(directory, slug))));

await writeBundle(output, "sfw-sites.json", makeBundle(sites));
