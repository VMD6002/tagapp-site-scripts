import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverExtractors, loadExtractor, makeBundle, writeBundle } from "./extractors";
import { newSite } from "./new-site";

let root: string;
let log: ReturnType<typeof spyOn>;

beforeEach(async () => {
  log = spyOn(console, "log").mockImplementation(() => {});
  root = await mkdtemp(join(tmpdir(), "site-scripts-"));
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "start");
});

afterEach(async () => {
  log.mockRestore();
  await rm(root, { recursive: true, force: true });
});

function git(...args: string[]) {
  const result = Bun.spawnSync(
    ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false",
      "-c", "core.hooksPath=/dev/null", ...args],
    { cwd: root },
  );
  if (!result.success) throw new Error(result.stderr.toString());
}

const option = { type: "number", key: "limit", label: "Limit", default: 5 };
const example = { id: "example", version: "1.0.0", name: "Example", hosts: ["www.example.com"] };

async function write(slug: string, metadata: object, files: Record<string, string> = {}) {
  const directory = join(root, "extractors", slug);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "site.json"), JSON.stringify(metadata));
  for (const [file, body] of Object.entries({ [`script.${slug}.js`]: "return;", ...files })) {
    await writeFile(join(directory, file), body);
  }
}

async function build(filename = "sites.json") {
  const directory = join(root, "extractors");
  const slugs = await discoverExtractors(directory);
  const sites = await Promise.all(slugs.map((slug) => loadExtractor(join(directory, slug))));
  await writeBundle(join(root, "bundles"), filename, makeBundle(sites));
}

const readBundle = async () => JSON.parse(await readFile(join(root, "bundles/sites.json"), "utf8"));

async function release(metadata: object = example, files?: Record<string, string>) {
  await write("example", metadata, files);
  await build();
  git("add", ".");
  git("commit", "-q", "-m", "release");
}

describe("version check", () => {
  const hook = { "beforeAdd.js": "data.a = 1;" };
  const changes: [string, object, Record<string, string>][] = [
    ["code", {}, { ...hook, "script.example.js": "return 1;" }],
    ["a hook", {}, { "beforeAdd.js": "data.a = 2;" }],
    ["an option", { options: [{ ...option, default: 6 }] }, hook],
    ["a host", { hosts: ["example.com"] }, hook],
  ];
  const released = { ...example, version: "1.9.0", beforeAddEnabled: true, options: [option] };

  test.each(changes)("changing %s needs a higher version", async (_, metadata, files) => {
    await release(released, hook);
    const before = await readBundle();

    await write("example", { ...released, ...metadata }, files);
    await expect(build()).rejects.toThrow(/example.*1\.9\.0.*1\.9\.0/);
    await write("example", { ...released, ...metadata, version: "1.8.9" }, files);
    await expect(build()).rejects.toThrow(/example.*1\.9\.0.*1\.8\.9/);
    expect(await readBundle()).toEqual(before);

    await write("example", { ...released, ...metadata, version: "1.10.0" }, files);
    await build();
    expect((await readBundle()).Example.version).toBe("1.10.0");
  });

  test("a renamed site is still the same script", async () => {
    await release();
    await write("example", { ...example, name: "Renamed" });
    await expect(build()).rejects.toThrow("example");
  });

  test("compares with the last commit, not with the last build", async () => {
    await release();
    await write("example", { ...example, version: "1.0.1" }, { "script.example.js": "return 1;" });
    await build();
    await write("example", { ...example, version: "1.0.1" }, { "script.example.js": "return 2;" });
    await build();
  });

  test("an unchanged, a new and a so far unversioned script pass", async () => {
    await mkdir(join(root, "bundles"));
    await writeFile(join(root, "bundles/sites.json"),
      JSON.stringify({ Example: { name: "Example", hosts: [], script: "old" } }));
    git("add", ".");
    git("commit", "-q", "-m", "unversioned");
    await release();
    await write("another", { ...example, id: "another", name: "Another", hosts: [] });
    await build();
    expect(Object.keys(await readBundle())).toEqual(["Another", "Example"]);
  });

  test("each bundle has its own history", async () => {
    await release();
    await write("example", example, { "script.example.js": "return 1;" });
    await build("other.json");
    await expect(build()).rejects.toThrow("example");
  });

  test("fails without a git history to compare with", async () => {
    await rm(join(root, ".git"), { recursive: true });
    await write("example", example);
    await expect(build()).rejects.toThrow("git");
  });
});

describe("site.json", () => {
  test.each([
    ["no id", { id: undefined }, "id"],
    ["an id that is not the folder name", { id: "other" }, "id"],
    ["no version", { version: undefined }, "version"],
    ["user settings", { user: { hosts: [] } }, "user"],
    ["an install record", { installed: { hash: "0" } }, "installed"],
  ])("rejects %s", async (_, metadata, message) => {
    await write("example", { ...example, ...metadata });
    await expect(build()).rejects.toThrow(message);
  });

  test("hosts may be empty", async () => {
    await write("example", { ...example, hosts: [] });
    await build();
    expect((await readBundle()).Example.hosts).toEqual([]);
  });
});

test("a bundle rejects two scripts with one id", () => {
  const site = { ...example, script: "return;" };
  expect(() => makeBundle([site, { ...site, name: "Other", hosts: [] }])).toThrow("Duplicate site id: example");
});

test("a new site builds as it is", async () => {
  await mkdir(join(root, "extractors"));
  await newSite(root, ["my-site", "--name", "My Site"]);
  await build();
  expect((await readBundle())["My Site"]).toMatchObject({ id: "my-site", version: "1.0.0", hosts: [] });
});
