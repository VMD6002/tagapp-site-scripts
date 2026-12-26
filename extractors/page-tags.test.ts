import { expect, test } from "bun:test";
import { join } from "node:path";
import { resolveSiteOptions } from "../../TagApp7.0/packages/utils/src/site";
import { loadExtractor } from "../tools/extractors";

const registrator = Bun.resolveSync("@happy-dom/global-registrator", join(import.meta.dir, "../../TagApp7.0/apps/extension"));
const { Window } = await import(Bun.resolveSync("happy-dom", registrator));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

type Details = Record<string, unknown> | "pending" | null;

/** Runs a site's real script on `html`; `run` calls its handler for the current address, `go` changes the address without a reload. */
async function open(slug: string, url: string, html: string, page: Record<string, unknown> = {}) {
  const site = await loadExtractor(join(import.meta.dir, slug));
  const window = new Window({ url });
  const { document } = window;
  document.write(html);
  Object.assign(window, page);
  // happy-dom has no layout and loads no images.
  window.HTMLElement.prototype.getClientRects = () => [{}];
  for (const name of ["naturalWidth", "naturalHeight"]) {
    Object.defineProperty(window.HTMLImageElement.prototype, name, { get: () => 640 });
  }
  // happy-dom cannot match a descendant selector inside :not(), which X's item selector uses.
  const queryAll = document.querySelectorAll.bind(document);
  document.querySelectorAll = (selector: string) => selector.includes(":not(article article)")
    ? [...queryAll("article")].filter((article) => !article.parentElement.closest('article, [role="dialog"]'))
    : queryAll(selector);
  let handler: (context: object) => Details | Promise<Details>;
  let options: { pick?: (context: object) => Element | null; key: (target: Element | null, url: URL) => string | null };
  const sh = {
    options: resolveSiteOptions(site),
    getOgImage: () => document.querySelector('meta[property="og:image"]')?.content,
    getUniqueIdFromString: (text: string) => text,
    toBase36: (id: string) => id,
    setDetails() {},
    waitFor: async (find: () => unknown) => (await find()) ?? null,
    watchSPA(run: typeof handler, opts: typeof options) {
      handler = run;
      options = opts;
    },
  };
  class Image {
    onerror?: () => void;
    removeAttribute() {}
    set src(_: string) {
      queueMicrotask(() => this.onerror?.());
    }
  }
  await new AsyncFunction("ctdls", "sh", "window", "document", "location", "Image", site.script)(
    {}, sh, window, document, window.location, Image);
  return {
    window,
    document,
    go: (to: string) => window.happyDOM.setURL(new URL(to, url).href),
    async run() {
      const current = new URL(window.location.href);
      const target = options.pick?.({ url: current, locked: () => document.querySelector("article, shreddit-post") }) ?? null;
      return await handler({
        url: current, target, key: options.key(target, current), signal: new AbortController().signal, trigger() {},
      }) as Record<string, any> | null;
    },
  };
}

const meta = (values: Record<string, string>) => Object.entries(values)
  .map(([name, value]) => `<meta property="og:${name}" content="${value.replaceAll('"', "&quot;")}">`).join("");

const youtube = (id: string, details: object) => ({ videoDetails: { videoId: id, title: "A walk", ...details } });

test("YouTube sends the video's keywords and hashtags, and its channel", async () => {
  const page = await open("youtube", "https://www.youtube.com/watch?v=aaaaaaaaaaa", `
    <div id="movie_player"></div><div id="comments"><a href="/hashtag/comment">#comment</a></div>`, {
    ytInitialPlayerResponse: youtube("aaaaaaaaaaa", {
      title: "A walk #Forest",
      author: "Example Channel",
      keywords: ["forest", "Slow TV", "#nature"],
      shortDescription: "Part #1 of 3. #Nature #hiking_trails#Fog\nhttps://example.com/#chapter https://example.com/a?b=#c R&#D",
    }),
  });
  expect(await page.run()).toMatchObject({
    rawTags: ["forest", "Slow TV", "nature", "hiking_trails", "Fog"],
    tagCandidates: ["User:Example Channel"],
  });
});

test("YouTube never uses the tags of the video before", async () => {
  const page = await open("youtube", "https://www.youtube.com/watch?v=aaaaaaaaaaa", `<div id="movie_player"></div>`, {
    ytInitialPlayerResponse: youtube("aaaaaaaaaaa", { author: "Example Channel", keywords: ["forest"] }),
  });
  expect((await page.run())?.rawTags).toEqual(["forest"]);

  page.go("/watch?v=bbbbbbbbbbb");
  expect(await page.run()).toBeNull();

  page.document.querySelector("#movie_player").getPlayerResponse = () => youtube("bbbbbbbbbbb", {});
  expect(await page.run()).toMatchObject({ identifier: "youtube_bbbbbbbbbbb", rawTags: [], tagCandidates: [] });
});

const xPhoto = (path: string) => `<a href="${path}/photo/1"><img src="https://pbs.twimg.com/media/abc?format=jpg"></a>`;
const xPost = (path: string, text: string, rest: string) =>
  `<article><a href="${path}">1h</a><div lang="en">${text}</div>${rest}</article>`;

test("X sends the hashtags and the author of the open post only", async () => {
  const page = await open("x", "https://x.com/example_user/status/100", `
    ${xPost("/example_user/status/100", `Up early <a href="/hashtag/Sunrise">#Sunrise</a> <a href="/hashtag/sunrise">#sunrise</a>
      #2 <a href="https://t.co/a">example.com/#top</a> <a href="/hashtag/日本">#日本</a>`, `${xPhoto("/example_user/status/100")}
      <div role="link" data-slot="embedded-tweet-frame">${xPost("/other_user/status/90", "#quoted", "")}</div>`)}
    ${xPost("/reply_user/status/101", "#reply", xPhoto("/reply_user/status/101"))}`);
  expect(await page.run()).toMatchObject({ rawTags: ["Sunrise", "日本"], tagCandidates: ["User:example_user"] });

  page.go("/reply_user/status/101");
  expect(await page.run()).toMatchObject({ rawTags: ["reply"], tagCandidates: ["User:reply_user"] });
});

test("X adds the hashtags of a quoted post when the clip is that post's media", async () => {
  const page = await open("x", "https://x.com/example_user/status/100", xPost("/example_user/status/100", "Look #wow", `
    <div role="link" data-slot="embedded-tweet-frame">
      ${xPost("/other_user/status/90", "#quoted #Wow", xPhoto("/other_user/status/90"))}</div>`));
  expect(await page.run()).toMatchObject({ rawTags: ["wow", "quoted"], tagCandidates: ["User:example_user"] });
});

test("X names no author when the address has none", async () => {
  const page = await open("x", "https://x.com/i/web/status/100",
    xPost("/i/web/status/100", "Plain", xPhoto("/i/web/status/100")));
  expect(await page.run()).toMatchObject({ rawTags: [], tagCandidates: [] });
});

const redditPost = (attributes: string, body = "") => `
  <shreddit-post id="t3_abc" post-type="image" post-title="A hill" permalink="/r/ExamplePics/comments/abc/a_hill/" ${attributes}>
    ${body}<div slot="post-media-container"><img data-post-media-primary src="https://i.redd.it/abc.jpg"></div>
  </shreddit-post>`;
const inExamplePics = 'subreddit-name="ExamplePics" subreddit-prefixed-name="r/ExamplePics"';
const redditUrl = "https://www.reddit.com/r/ExamplePics/comments/abc/a_hill/";

test("Reddit sends the flair, the author, the community and a scope for it", async () => {
  const page = await open("reddit", redditUrl, `
    ${redditPost(`author="example_user" ${inExamplePics}`, `
      <div slot="post-flair"><shreddit-post-flair slot="post-flair"><a><span> Original
        Photo </span></a></shreddit-post-flair></div>
      <div><shreddit-post-flair slot="post-flair">Embedded</shreddit-post-flair></div>`)}
    <shreddit-comment><shreddit-post-flair slot="post-flair">Comment</shreddit-post-flair></shreddit-comment>`);
  expect(await page.run()).toMatchObject({
    defaultTags: ["Site:Reddit"],
    scope: "Reddit/r/ExamplePics",
    rawTags: ["Original Photo"],
    tagCandidates: ["User:example_user", "Subreddit:ExamplePics"],
  });
});

test("Reddit invents nothing for a deleted author, a profile post or a post without flair", async () => {
  const page = await open("reddit", redditUrl, redditPost(
    'author="[deleted]" subreddit-name="u_example_user" subreddit-prefixed-name="u/example_user"',
    '<shreddit-post-flair slot="post-flair"></shreddit-post-flair>'));
  expect(await page.run()).toMatchObject({ scope: "Reddit/u/example_user", rawTags: [], tagCandidates: [] });
});

test("Reddit does not name the crossposter as the author of the original gallery", async () => {
  const page = await open("reddit", redditUrl, redditPost(
    `author="example_user" ${inExamplePics} content-href="https://www.reddit.com/gallery/xyz"`,
    '<gallery-carousel><li><img src="https://preview.redd.it/one.jpg"></li></gallery-carousel>'));
  expect(await page.run()).toMatchObject({ identifier: "reddit_xyz", tagCandidates: [] });
});

const art = (id: number) => `https://www.deviantart.com/exampleartist/art/A-Hill-${id}`;

test("DeviantArt sends the artwork's own tags and its artist", async () => {
  const image = "https://images-wixmp.wixmp.com/f/hill.jpg";
  const tag = (name: string) => `<a href="/tag/${name}" data-tagname="${name}">${name}</a>`;
  const page = await open("deviantart", art(10), `<head><link rel="canonical" href="${art(10)}">
    ${meta({ url: art(10), image })}</head><body><main><h1>A Hill</h1><img src="${image}">
    <div>${tag("landscape")}${tag("Landscape")}${tag("fog")}</div>
    <section>${tag("recommended")}</section></main></body>`);
  expect(await page.run()).toMatchObject({
    defaultTags: ["Site:DeviantArt"],
    rawTags: ["landscape", "fog"],
    tagCandidates: ["Artist:exampleartist"],
  });

  page.go(art(11));
  expect(await page.run()).toBeNull();
});

const instagram = (address: string, caption: string) => meta({
  url: `https://www.instagram.com/${address}/`,
  title: `Example #1 Fan #fanpage on Instagram: "${caption}"`,
  image: "https://cdn.example.com/a.jpg",
});

test("Instagram reads the caption in the metadata, not the reels loaded around it", async () => {
  const page = await open("instagram", "https://www.instagram.com/reels/AAA/", `<head>
    ${instagram("example.user/reel/AAA", "Night sky\n\n#milkyway #NightSky#stars #milkyway")}</head>
    <body><main><a href="/explore/tags/other/">#other</a></main></body>`);
  expect(await page.run()).toMatchObject({
    identifier: "instagram_AAA",
    rawTags: ["milkyway", "NightSky", "stars"],
    tagCandidates: ["User:example.user"],
  });
});

test("Instagram sends no tags from metadata of another post", async () => {
  const page = await open("instagram", "https://www.instagram.com/reel/AAA/",
    `<head>${instagram("example.user/reel/BBB", "#other")}</head>`);
  expect(await page.run()).toMatchObject({ identifier: "instagram_AAA", rawTags: [], tagCandidates: [] });
});

test("Instagram clears the clip on another post and shows it again on the way back", async () => {
  const page = await open("instagram", "https://www.instagram.com/p/AAA/",
    `<head>${instagram("example.user/p/AAA", "#stars")}</head>`);
  expect((await page.run())?.rawTags).toEqual(["stars"]);
  page.go("/example.user/p/BBB/");
  expect(await page.run()).toBeNull();
  page.go("/");
  expect(await page.run()).toBeNull();
  page.go("/p/AAA/");
  expect((await page.run())?.rawTags).toEqual(["stars"]);
});

const facebookPost = (path: string, text: string) => `<div role="article"><a href="${path.split("/posts")[0]}?ref=1">Example Page</a>
  <a href="${path}">1h</a><div data-ad-preview="message">${text}</div>
  <a href="/photo/?fbid=5"><img src="https://scontent.fbcdn.net/v/t39/a.jpg"></a>
  <div role="article" aria-label="Comment by Someone"><div data-ad-preview="message">#comment</div></div></div>`;

test("Facebook sends the hashtags and the page of the open post only", async () => {
  const page = await open("facebook", "https://www.facebook.com/ExamplePage/posts/10", `
    ${facebookPost("/OtherPage/posts/11", "#other")}
    ${facebookPost("/ExamplePage/posts/10", "Launch day \u202a#\u200eRockets\u202c #rockets #Moon")}`);
  expect(await page.run()).toMatchObject({ rawTags: ["Rockets", "Moon"], tagCandidates: ["User:ExamplePage"] });

  page.go("/OtherPage/posts/11");
  expect(await page.run()).toMatchObject({ rawTags: ["other"], tagCandidates: ["User:OtherPage"] });
  page.go("/OtherPage/posts/12");
  expect(await page.run()).toBeNull();
});

test("Facebook names no author for a group post", async () => {
  const page = await open("facebook", "https://www.facebook.com/groups/example/posts/10",
    facebookPost("/groups/example/posts/10", "Hello"));
  expect(await page.run()).toMatchObject({ rawTags: [], tagCandidates: [] });
});

test("Facebook reads the description when it belongs to the item", async () => {
  const image = "https://scontent.fbcdn.net/v/t39/a.jpg";
  const page = await open("facebook", "https://www.facebook.com/photo/?fbid=5", `<head>
    ${meta({ url: "https://www.facebook.com/photo/?fbid=5", image, title: "Example Page", description: "Dust #Mars" })}</head>`);
  expect(await page.run()).toMatchObject({ rawTags: ["Mars"], tagCandidates: [] });
  page.go("/photo/?fbid=6");
  expect(await page.run()).toBeNull();
});
