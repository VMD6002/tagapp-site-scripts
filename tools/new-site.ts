import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { slugPattern, validateHost } from "./extractors";

export async function newSite(root: string, args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      name: { type: "string" },
      host: { type: "string", multiple: true },
    },
  });
  const [slug] = positionals;
  const name = values.name?.trim();
  const hosts = values.host ?? [];
  if (positionals.length !== 1 || !slugPattern.test(slug ?? "") || !name || name === "__proto__") {
    throw new Error('Usage: bun tools/new-site.ts <slug> --name "Site Name" [--host www.example.com]');
  }
  for (const host of hosts) validateHost(host);
  if (new Set(hosts).size !== hosts.length) throw new Error("Each host must be listed once");

  const directory = join(root, "extractors", slug);
  const prefix = slug.replace(/-/g, "");
  await mkdir(directory);
  try {
    await writeFile(join(directory, "site.json"), JSON.stringify({
      id: slug, version: "1.0.0", name, hosts, mainWorld: false, allFrames: false,
    }, null, 2) + "\n", { flag: "wx" });
    await writeFile(join(directory, `script.${slug}.js`),
      `// Replace this starter with an item check and populate ctdls.\n// ctdls.identifier = \`${prefix}_\${id}\`;\nreturn;\n`,
      { flag: "wx" });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  console.log(`Created ${directory}. Set the supported paths, fill in the script, then rebuild.`);
}

if (import.meta.main) await newSite(join(import.meta.dir, ".."), Bun.argv.slice(2));
