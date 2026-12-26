import { expect, test } from "bun:test";
import { join } from "node:path";
import { resolveSiteOptions } from "../../../TagApp7.0/packages/utils/src/site";
import { loadExtractor } from "../../tools/extractors";

const site = await loadExtractor(join(import.meta.dir));

async function split(text: string, options?: Record<string, number>) {
  const sh = { options: resolveSiteOptions({ ...site, user: { options } }), watchSPA() {} };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const splitComment = await new AsyncFunction("ctdls", "sh", `${site.script}\nreturn splitComment;`)({}, sh);
  return splitComment(text);
}

test("a title has at most 10 words and 65 characters by default", async () => {
  expect(await split("1 2 3 4 5 6 7 8 9 10")).toEqual({ title: "1 2 3 4 5 6 7 8 9 10", rest: "" });
  expect(await split("1 2 3 4 5 6 7 8 9 10 11 12")).toEqual({ title: "1 2 3 4 5 6 7 8 9 10...", rest: "11 12" });
  expect((await split("a".repeat(65))).title).toBe("a".repeat(65));
  expect(await split("a".repeat(66))).toEqual({ title: `${"a".repeat(65)}...`, rest: "a" });
});

test("the user's limits replace the defaults", async () => {
  expect(await split("one two three", { titleWordLimit: 2 })).toEqual({ title: "one two...", rest: "three" });
  expect(await split("one two three", { titleCharacterLimit: 5 })).toEqual({ title: "one...", rest: "two three" });
});
