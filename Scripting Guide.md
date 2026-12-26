A site script tells TagApp what the current page is: its title, cover, a stable id and how to download it. The Supported Sites page edits scripts; this guide covers writing them. Start with the recipes in section 1, look fields up in section 2, helpers in section 3, and read sections 4 to 6 when you need galleries, a special execution mode or hooks.

## Site setup and verification

See [Extractor Notes](Extractor%20Notes.md) for observed failure modes and site-specific checks.

### Add an extractor

Run the scaffold from the target repository:

```bash
bun tools/new-site.ts example --name "Example" --host www.example.com
```

Repeat `--host` for additional exact hosts, or leave it out for a site whose address only the user knows. The command creates `extractors/example/site.json` and `extractors/example/script.example.js`. An extractor must contain exactly one `script.<label>.js` and one `site.json`. The label helps you find the file in an editor. The build discovers the folder automatically and uses `site.json` for the id, version, name, hosts, paths, presets, and options. The id must be the folder name.

Replace the starter with the script body and add one of the hook files from the [hooks reference](#6-site-hooks) beside it if needed. Set the corresponding enabled field in `site.json` to enable a hook. Update [Supported.md](Supported.md) with the coverage you verified, then run `bun tools/build-sites.ts`. Import the updated JSON from `bundles/`.

TagApp assigns each exact host to one site per profile before checking path patterns. Put disjoint routes on the same host in the same extractor. The build rejects duplicate site names and exact hosts within each bundle.

### Choose hosts and paths

- Support the English site. Omit language-specific subdomains. Check mobile or alternate domains separately when they serve a distinct English site. Test mobile hosts with both desktop and mobile user agents before dropping them. A redirect seen only on desktop can leave the mobile host active for Android and iPhone.
- Probe both the bare and `www` host. The final URL shows which host actually serves the route.

  ```bash
  curl -sSIL --max-time 5 -o /dev/null -w '%{http_code} %{url_effective}\n' https://example.com/
  curl -sSIL --max-time 5 -o /dev/null -w '%{http_code} %{url_effective}\n' https://www.example.com/
  ```

- If the bare host redirects to `www`, register `www` only. If `www` redirects to the bare host or is confirmed unsupported, register the bare host only. Keep both when both independently serve the English site and are supported by the script. A timeout, blocked request, or bot challenge is inconclusive. Check a representative page in the browser when possible.
- Use narrow path patterns for full-page detail routes. Omit `matchPatterns` for host-wide registration, including SPAs that can open a detail view from many entry routes. An explicit empty array matches no pages. Use route checks in the script to decide when to show Clip details.

### Handle in-page navigation

- Test a detail link in a fresh tab and by clicking it from a listing. A site may open a standalone page on reload but use a modal and a history change when clicked from search, a feed, or a library.
- For these modal SPAs, register on the entry routes as well as detail routes. Key `sh.watchSPA` by the active item, use its abort signal while waiting for details, and return `null` when the route returns to the listing. Scope the title and cover to the active modal or its matching result. The listing’s page title or player state may persist behind the modal.
- Check forward navigation, direct loads, dismissal, and browser Back. Wait for the identifier to match the newly active item. When a route has no supported item, verify that the previous Clip details clear.

### Titles, tags, and presets

- Use a stable site-prefixed identifier (`<prefix>_<id>`) and a canonical item URL. The extractor folder `<slug>` is the source of truth for `<prefix>` (lowercased alphanumerics only, stripping hyphens if any). When choosing a new `<slug>`, start from the canonical site's second-level domain lowercased with non-alphanumerics stripped (for example, `www.example-site.com` → `examplesite`), using a distinct service subdomain when the site lives on a shared host (for example, `service.host.example` → `service`), or including the TLD or established site name when the bare domain label would be ambiguous or overly generic. Apply only three exceptions to `<prefix>_<id>`:
  - **Separate ID spaces on one site (or multi-source aggregators):** add a lowercase type or source infix (`<prefix>_<type>_<id>` or `<prefix>_<source>_<sourceKey>_<id>`). When the infix names an upstream source site, derive `<source>` by the same slug rule (and share the primary source's slug across mirror hosts that share one ID space).
  - **Sister or mirror sites sharing one ID space:** use the primary site's `<prefix>_` across both extractors so items deduplicate.
  - **Cross-site embeds:** reuse the canonical source extractor's `<prefix>_` when emitting that source's native item ID.
  Check existing extractors before finalizing a new prefix, and never rename a prefix or infix once items have been indexed in TagApp, because changing `identifier` breaks duplicate detection. Keep the displayed title. Strip a site suffix only if the site actually adds it. For modals, use the item title when the document title still describes the listing.
- TagApp supplies `Site:<name>` by default. Append additional tags to `ctdls.defaultTags`, or include the site tag when returning a replacement array.
- For general yt-dlp video sites, offer 1080p, 720p, 480p, and 360p with `-S res:<height>`, plus **None** with empty flags. Use 480p as the default unless the site needs a different preset scheme. Direct file and gallery downloads use their media URLs and hide these presets.
- Use site-specific format IDs when the extractor exposes them. Confirm the default preset is one of the available options, and test what the flags select before assuming the label is accurate.

### Build, import, and check

- Rebuild the affected bundles from the sources. The build fails if a script changed since the last commit and its version did not go up. Commit and push the tracked changes. Follow the machine-local deployment notes when available.
- Import into the intended TagApp profile using **Supported Sites → Import JSON**. TagApp matches by script id first, then by site name. Review the matches in the import dialog and choose which scripts to import. Confirm the matching site registration and open a fresh tab to test injection. A registration alone does not establish that the script found an item.
- For browser checks, `TagAppSiteData` indicates site data was injected, `TagAppScriptError` reports runner errors, and `TagAppContentDetails` can be parsed to verify the expected identifier and download type. Its presence alone does not prove that an item was found. Keep browser profiles, local endpoints, credentials, and deployment helpers out of version control.

## 1. Quick start and recipes

### How a script works

- The script is the body of an `async` function with two parameters, `ctdls` (the item's details, filled in by you) and `sh` (the script helpers). `await` and `return` work directly; there is no need to wrap anything in `async`.
- TagApp registers the script with Chrome's user scripts API. It runs on every page of the site's hosts (filtered by the path patterns) once the page has loaded.
- **Plain scripts:** fill `ctdls` and finish. When the script returns, TagApp hands `ctdls` to the overlay, which checks whether the item is already saved.
- **Single-page apps:** call `sh.watchSPA(...)`. It runs your handler for the current page and again on every navigation, feed scroll and closed dialog, and shows whatever the handler returns. Your script returns right after calling it: never write `await new Promise(() => {})` or a `setInterval`.
- `ctdls.identifier` must be unique per item and must never change for the same item. A new site starts from a template whose first line builds it from the lowercased host name plus `sh.getUniqueIdFromString(location.href)`. `location.href` includes the query string, so tracking parameters change the id; use `location.origin + location.pathname` instead when the site adds them.
- If your script throws, the overlay shows `Site script "<name>" failed: <error>`. A syntax error stops the script from loading at all; check the page's console.
- **`$Key` constants.** With **Shorten URLs when saving** (`replaceWithKeyOnUpdate`, on by default), TagApp expands constants in the script body when it registers the script. This applies to both the default user-script world and **Run in the page's JavaScript**. Local mode uses the site owner's profile settings, including with Cross User Scripts. Remote mode uses that profile's TagApp server and falls back to its local settings if the server is unavailable. The DOM's `TagAppSiteData` carries the script as stored. Option values (`sh.options`) are not expanded.
- **Writing placeholders.** Use a defined name such as `const base = "$DECK";`. Names match letters, numbers and underscores and are case-sensitive. TagApp leaves unknown names, JavaScript template expressions and calls such as `$("a")` intact unless they contain a defined `$Key`. Values are inserted verbatim in a single pass before JavaScript parsing. Provide any escaping the surrounding JavaScript needs for quotes, backslashes or line breaks.
- After editing a site, changing constants or switching profile, reload open tabs: they keep what was registered when they loaded. A host includes the port (`localhost:3000`).

### Editing a site in TagApp

The Supported Sites page edits a site as a form with four tabs. **Your settings** holds what you choose: default tags and groups for new items, the default quality, hook switches, your own hosts, and one input for each option the script declares. A field you changed has a **Reset to script default** button. The other tabs hold what the script brings: **Script details** (name, hosts, path patterns, the run-in-page and run-in-iframes switches, and the download presets), **Script** and **Hooks** (their code). **Save** saves every tab. A site without a host does nothing until you add one. The **Scripting guide** button opens this guide.

**Site list > Import site list** adds or updates scripts from a file. It first lists what each script will do: new, an update with both versions, the same or an older version, or edited by you. New scripts and updates are ticked. Tick another one only if you want to replace the code you have. Your settings stay unless you also tick "Also restore my settings from this file", which appears when the file has some.

Each of the six hooks has its own on/off switch, and a hook that is off, empty or blank is ignored. Hooks are described in [section 6](#6-site-hooks).

### Id, version and options

A site has two halves. The **script half** is what you write: code, hooks, hosts, path patterns, presets, and the three fields below. **Your settings** are what the user chose: extra hosts, the default preset, hook switches and option values. A newer script replaces the script half and keeps the settings.

- `id`: lowercase words joined by dashes, such as `example-video`. It says which script this is, so keep it forever, even if the name changes: an import finds your site by `id` first, then by name.
- `version`: `major.minor.patch`, such as `1.2.0`. Raise it with every change; an import ticks a script you already have only when its version is newer.
- `options`: values the user may change without editing code. Read them as `sh.options.<key>`, in the script and in every hook (library hooks too).

```json
{
  "id": "example-video",
  "version": "1.0.0",
  "options": [
    { "type": "number", "key": "titleLimit", "label": "Longest title", "default": 65, "min": 10, "max": 200 },
    { "type": "switch", "key": "closeTab", "label": "Close the tab after saving", "default": false }
  ]
}
```

```js
ctdls.title = document.title.slice(0, sh.options.titleLimit);
```

```js
// afterAdd
if (data.context === "page" && sh.options.closeTab) window.close();
```

The types are `switch`, `text`, `number` (optional `min` and `max`) and `choice` (`choices` is a list of `{ label, value }`, and `default` is one of the values). Each `key` is a JavaScript name used once in the script. `sh.options` always has every declared option: the user's value while it still fits, else the default. It is read-only.

**Never put a secret in an option.** With [Run in the page's JavaScript](#run-in-the-pages-javascript-main-world-optional-per-site) the page can read every option value.

Renaming or removing an option loses what the user chose for it, and changing how `ctdls.identifier` is built makes saved items look new. Avoid both.

### Recipe 1: a single page

One item per page load, nothing to watch. Use this for sites that load a new document on every navigation.

```js
const path = location.origin + location.pathname;
ctdls.identifier = `example_${sh.getUniqueIdFromString(path)}`;
ctdls.url = path;
ctdls.title = document.querySelector("h1")?.textContent?.trim() || document.title;
ctdls.cover = sh.getOgImage();

// Optional: wait for something that renders late, then add a download.
const video = await sh.waitFor("video[src]", { timeout: 5000 });
if (video) {
  ctdls.downloadType = "direct";
  ctdls.contentUrl = video.src;
}
```

### Recipe 2: a route SPA

A site that changes the URL without loading a new document. `sh.watchSPA` calls the handler for the current URL and again whenever it changes. Return the details, `null` to hide the overlay on pages that are not an item, `"pending"` to keep the overlay while data loads, or `undefined` to leave it untouched.

```js
sh.watchSPA(
  async ({ url, signal }) => {
    const id = url.pathname.match(/^\/watch\/(\d+)/)?.[1];
    if (!id) return null; // not a video page: hide the overlay

    // The page renders the title after the route changes. `signal` aborts the wait
    // as soon as the user navigates on, so a slow page never writes stale details.
    const title = await sh.waitFor("h1.video-title", { timeout: 5000, signal });
    if (!title) return null;

    return {
      identifier: `example_${sh.toBase36(id)}`,
      url: `${url.origin}/watch/${id}`,
      title: title.textContent.trim(),
      cover: sh.getOgImage(),
    };
  },
  { key: (_target, url) => url.pathname.match(/^\/watch\/(\d+)/)?.[1] ?? null },
);
```

`ctdls` is optional here: the returned details are merged over the site's defaults (`site`, and `defaultTags: ["Site:<name>"]`).

### Recipe 3: feed and detail pages (Reddit style)

A feed of cards where the overlay follows the card the user is looking at (or has pressed), and a detail page for a single post. `itemSelector` turns on card locking, `pick` chooses the target per route (the detail page's post, or `locked()` on the feed), and `key` gives every post a stable identity, so a virtualised feed that recycles elements is not mistaken for a new post.

```js
// post id -> details; `null` while the request runs, `false` when it failed
const posts = new Map();
const load = (id, trigger) => {
  posts.set(id, null);
  fetch(`/api/posts/${id}.json`)
    .then((res) => res.json())
    .then((json) => posts.set(id, json), () => posts.set(id, false))
    .finally(() => trigger(0)); // ask for a fresh run once the answer is in
};

sh.watchSPA(
  ({ target, trigger }) => {
    if (!target) return null;
    const id = target.getAttribute("data-post-id");
    const post = posts.get(id);
    if (post === undefined) load(id, trigger);
    if (post === undefined || post === null) return "pending"; // keep the overlay, no flicker
    if (!post) return null; // the request failed
    return {
      identifier: `example_${id}`,
      url: `${location.origin}/post/${id}`,
      title: post.title,
      cover: post.thumbnail,
    };
  },
  {
    itemSelector: "article.post", // feed cards
    pick: ({ url, locked }) => {
      const detail = url.pathname.match(/^\/post\/(\w+)/)?.[1];
      return detail
        ? document.querySelector(`article.post[data-post-id="${detail}"]`)
        : locked(); // on the feed: the pressed card, else the one nearest the viewport centre
    },
    key: (target) => target?.getAttribute("data-post-id") ?? null,
  },
);
```

`"pending"` keeps what the overlay shows only while the key is the same as when it was shown, so moving to another card clears the overlay instead of showing the previous card's details.

### Recipe 4: aggregator page with an iframe host

An aggregator page embeds a player from another site. Two sites cooperate: the embed host publishes the media it plays, and the aggregator listens and decides what to show.

**The embed host** (a site for the player's host with **Run in iframes too** on). It runs inside the iframe and publishes public details to the page that embeds it:

```js
if (!sh.isIframe()) return; // opened as its own tab: nothing to publish

const video = await sh.waitFor("video", { timeout: 15000 });
if (!video) return;

const publish = () =>
  sh.iframe.publish({
    title: document.title,
    ...(video.currentSrc.startsWith("http") && { contentUrl: video.currentSrc }),
    ...(video.poster && { cover: video.poster }),
  });
publish();
```

**The aggregator** (a site for the aggregator's hosts, top frame). `hosts` is required: only frames from those hosts are accepted. `trigger` asks the watcher for a fresh run whenever an embed publishes or leaves.

```js
let watch;
const embeds = sh.iframe.listen(() => watch?.trigger(), {
  hosts: ["streamhost.com", "*.cdn.net"],
});

watch = sh.watchSPA(({ url }) => {
  const embed = embeds.entries().at(-1); // the newest embed; use `meta.iframe` to pick the visible one
  const id = url.pathname.match(/^\/video\/(\d+)/)?.[1];
  if (!id) return null;
  if (!embed) return "pending"; // the player has not published yet
  const { data } = embed;
  return {
    identifier: `aggregator_${sh.toBase36(id)}`,
    url: `${url.origin}/video/${id}`,
    title: data.title || document.title,
    cover: data.cover || sh.getOgImage(),
    downloadType: data.contentUrl ? "direct" : undefined,
    contentUrl: data.contentUrl,
  };
});
```

For a page with a single embed and no navigation, a plain script is simpler: fill `ctdls` from the page, then `const msg = await sh.iframe.wait({ hosts: ["streamhost.com"], timeout: 8000 })` and copy `msg.data.contentUrl` into `ctdls.contentUrl` before returning.

### Principles and tips

1. Prefer built-in variables. Print `window` in the console and look for a variable that stands out. Many sites also embed JSON for SEO: `sh.getMicroData()` reads it. A site whose state lives in page variables can run in the page's own JavaScript ([section 5](#5-execution-modes)).
2. Use a low resolution thumbnail for `ctdls.cover`: do not take the main image, and look for a smaller variant.
3. Shorten URLs as far as you can. Often only the id at the end matters:
   - `someSite.com/video/how-i-built-a-dam-10000` and `someSite.com/video/10000` are the same video, so use the second.
   - Sometimes it is one search parameter: in `someSite.com/video?v=10000&j=sdasdd` only `v` matters; read it with `sh.getQueryParam("v")`. (On YouTube a `t` parameter may be present to start a video at a given time.)
4. Compress an integer id with `sh.toBase36()`. For a site with no id other than a long title, use `sh.getUniqueIdFromString()`.
5. Use the built-in helpers ([section 3](#3-sh-helpers-reference)) instead of writing your own timers and observers.
6. Check what throws: a missing element is the usual cause of `Site script "<name>" failed`. Optional chaining (`?.`) and `sh.waitFor` are the tools for it.

## 2. `ctdls` fields and download types

`ctdls` is a `SiteContentDetails`. It starts with `site` set to the site's name and `defaultTags` set to `["Site:<name>"]`. Everything else is `undefined` or empty until you fill it. With `sh.watchSPA` or `sh.setDetails` you pass these fields as an object instead; missing ones get the same defaults.

| Field | Type | Meaning |
| --- | --- | --- |
| `identifier` | `string` | Required. Unique per item and never changing; it becomes the item's id. The overlay waits for it before it looks the item up. |
| `title` | `string` | The item's title. |
| `url` | `string` | The page's URL, shortened as far as you can ([tips](#principles-and-tips)). |
| `site` | `string` | The site's name in TagApp; it becomes the item's `scraper`. Prefilled. Download presets are resolved from the site named here. |
| `defaultTags` | `string[]` | Tags pre-filled for a new item. Prefilled with `Site:<name>`; add your own (`["Site:Example", "Has:Subtitles"]`). |
| `cover` | `string \| undefined` | Cover image URL (low resolution is best). For a gallery, one of the slides. |
| `extraData` | `string \| undefined` | Notes. The overlay starts them with `Web: <url>` and appends this text. Join several lines with a blank line (`"\n\n"`). |
| `downloadType` | `string \| undefined` | How the Vault downloads the item: see below. |
| `contentUrl` | `string \| undefined` | The file or stream to download, for `direct` and `direct-stream`. |
| `contentUrls` | `string[] \| undefined` | Slide URLs of a gallery (`direct-gallery`), in order: [section 4](#4-galleries-and-script-groups). |
| `groups` | `string[] \| undefined` | Group titles to pre-fill for a new item: [section 4](#4-galleries-and-script-groups). |
| `scope` | `string \| undefined` | Scope for smart-tagging rules and mappings (e.g. `"Suwayomi/AllPornComic"`). Defaults to `site`. |
| `rawTags` | `string[] \| undefined` | Un-namespaced source tags or genres used for scope mappings and first-save raw-tag learning. |
| `tagCandidates` | `string[] \| undefined` | Formatted `Parent:Value` candidate tags checked against explicit mappings and per-parent candidate trust. |

`sh.setDetails` (and so `sh.watchSPA`) trims and deduplicates `defaultTags`, `groups`, `rawTags`, and `tagCandidates`, turns empty lists into "absent", trims `scope`, converts the string fields to strings and drops unknown keys.

### Download types

`ctdls.downloadType` decides how the Vault downloads the item after **Send to server** (private edition):

| Type | What the Vault does |
| --- | --- |
| `"direct"` | Fetches the plain file at `ctdls.contentUrl` (no yt-dlp). |
| `"direct-gallery"` | Fetches every URL in `ctdls.contentUrls` as plain files. |
| `"direct-stream"` | Runs yt-dlp on `ctdls.contentUrl` (for HLS or DASH streams) with the selected preset. |
| `"yt-dlp"` | Runs yt-dlp on the item's `url`. |

These four are the only types the Vault downloads: any other value, or none, is rejected by the Vault, and the clip modal offers no download button for it. With a Vault address set (local mode) or the TagApp server paired with a Vault (remote mode), the clip modal has an extra footer button that saves the item and then queues it in the Vault, for the four supported types only. What the Vault does with them, the audio and cookie tags and the queue: the Downloads section of the Vault's Reference page.

### Presets

The site's download presets (Script details) are yt-dlp flags offered in the clip modal; the chosen one is sent as the item's `download.flags`.

Use **None** for a preset with empty yt-dlp flags.

- Presets are resolved from the site named in `ctdls.site`, falling back to the host page's site when that site is not in the current profile (hooks still come from the host page's site).
- When an existing item's stored preset is no longer among the resolved site's presets (for a preset-enabled `downloadType`), the overlay replaces it with the site's default preset.
- Presets are hidden for `direct` and `direct-gallery`, and shown for `direct-stream` and `yt-dlp`.

## 3. `sh.*` helpers reference

`sh` (short for script helpers) is the second parameter of the script. The helpers below are the same in both JavaScript worlds ([section 5](#5-execution-modes)). The table says where each one works:

- **Worlds**: `both` is the user script world and the page's own world (Run in the page's JavaScript). Every helper currently exists in `both`.
- **Frames**: `top` does something only in the top page (in an iframe it warns and does nothing, or returns an inert result); `sub` is meant for an iframe of an `allFrames` site; `any` works everywhere.
- **Page hooks**: `yes` if a page hook's `sh` has it ([section 6](#6-site-hooks)). In library hooks `sh` holds only `sh.options`.

| Helper | Worlds | Frames | Page hooks |
| --- | --- | --- | --- |
| `sh.options` (a value, [Id, version and options](#id-version-and-options)) | both | any | yes |
| `sh.sleep` | both | any | yes |
| `sh.toBase36` | both | any | yes |
| `sh.getMicroData` | both | any | yes |
| `sh.getOgImage` | both | any | yes |
| `sh.getUniqueIdFromString` | both | any | yes |
| `sh.getQueryParam` | both | any | yes |
| `sh.getQueryParams` | both | any | yes |
| `sh.log` | both | any | yes |
| `sh.decodeHtmlEntities` | both | any | yes |
| `sh.waitFor` | both | any | yes |
| `sh.clickRemove` | both | any | yes |
| `sh.isIframe` | both | any | no |
| `sh.isOverlayOpen` | both | any | no |
| `sh.setDetails` | both | top | no |
| `sh.watchSPA` | both | top | no |
| `sh.iframe.publish` | both | sub | no |
| `sh.iframe.listen` | both | top | no |
| `sh.iframe.wait` | both | top | no |
| `sh.clickUpdateOrRefresh` | both | any | no |
| `sh.SPAContentRefresh` | both | any | no |

### Overlay

The overlay is the clip toolbar and dialog. It lives in the top page only, so in an iframe the questions about it answer "no" and nothing is shown.

#### `sh.setDetails`

```ts
setDetails(details: Partial<SiteContentDetails> | null): boolean
```

Shows the details in the overlay. The site's defaults (`site`, `defaultTags`) fill what is missing, and identical details are sent only once. `null` clears the overlay once. Returns whether it sent anything. Top frame only. This is the one write path from a script to the overlay; `sh.watchSPA` uses it for everything its handler returns.

```js
sh.setDetails({ identifier: "x_1", title: document.title, url: location.href });
```

#### `sh.isOverlayOpen`

```ts
isOverlayOpen(): boolean
```

True while the overlay's update or confirm dialog is open (it reads `data-modal-open` on `<tag-app-overlay>`). Always false in a subframe. Use it instead of looking at the dialog's own elements. `sh.watchSPA` already pauses while it is open.

```js
if (sh.isOverlayOpen()) return undefined;
```

#### `sh.isIframe`

```ts
isIframe(): boolean
```

True when the script runs in an iframe, not the top frame.

```js
if (sh.isIframe()) return;
```

#### `sh.clickRemove`

```ts
clickRemove(): void
```

Hides the clip overlay (the DOM bridge's `#remove`). Prefer `sh.setDetails(null)`, which also remembers that the overlay is cleared. Does nothing in an iframe.

```js
sh.clickRemove();
```

#### `sh.clickUpdateOrRefresh` and `sh.SPAContentRefresh` (legacy)

```ts
clickUpdateOrRefresh(): void
SPAContentRefresh(): void
```

The original way to show details: write `ctdls` into the details element and ask the overlay to load it. TagApp calls `clickUpdateOrRefresh()` for you when a plain script returns. `SPAContentRefresh()` is the same with errors logged instead of thrown. After `sh.watchSPA` has been called they warn (once) and call `sh.setDetails(ctdls)` instead, so there is only one write path. Prefer `sh.setDetails` or `sh.watchSPA`. An old `firstRun` argument is ignored.

```js
sh.clickUpdateOrRefresh();
```

### DOM and async

#### `sh.sleep`

```ts
sleep(ms: number): Promise<void>
```

Waits for the given number of milliseconds. Prefer `sh.waitFor` when you are waiting for something on the page.

```js
await sh.sleep(500);
```

#### `sh.waitFor`

```ts
waitFor<T = Element>(
  selectorOrFn: string | (() => T | null | undefined | false),
  opts?: { timeout?: number; interval?: number; signal?: AbortSignal },
): Promise<T | null>
```

Resolves with the first truthy probe: an element for a CSS selector, or whatever the function returns. It probes at once, then on every DOM change and every `interval` milliseconds (default `250`, `0` turns polling off). Resolves `null` on timeout (`timeout` defaults to `10000`; `Infinity` waits for ever) or when `signal` aborts. A function that throws rejects. Everything it started is removed in every outcome.

```js
const video = await sh.waitFor("video", { timeout: 5000 });
const player = await sh.waitFor(() => window.player?.ready && window.player, { interval: 100 });
```

#### `sh.getMicroData`

```ts
getMicroData(): unknown
```

Parses the page's first `ld+json` script, the linked data sites embed for search engines. It often holds a clean title and cover. Throws when the page has none.

```js
const data = sh.getMicroData();
```

#### `sh.getOgImage`

```ts
getOgImage(): string | undefined
```

The page's cover image from the `og:image` meta tag, if it has one.

```js
ctdls.cover = sh.getOgImage();
```

#### `sh.getUniqueIdFromString`

```ts
getUniqueIdFromString(str: string): string
```

A short stable id (at most 7 characters, base 36) from a 32-bit FNV-1a hash of any string. Use it for sites with no id other than a long title or a URL.

```js
ctdls.identifier = sh.getUniqueIdFromString(location.href);
```

#### `sh.getQueryParam`

```ts
getQueryParam(name: string, url?: string | URL | Location): string | null
```

One query parameter of the page's URL, or of `url` (for example the `url` a `sh.watchSPA` handler gets). The first value when the key repeats; `null` when it is absent or when `url` cannot be parsed. It never throws.

```js
const id = sh.getQueryParam("v");
```

#### `sh.getQueryParams`

```ts
getQueryParams(url?: string | URL | Location): Record<string, string>
```

Every query parameter as a plain object, so you can destructure it. The first value wins for a repeated key; `{}` when `url` cannot be parsed.

```js
const { v, t } = sh.getQueryParams();
ctdls.url = `${location.origin}/watch?v=${v}`; // drop `t` and the tracking parameters
```

#### `sh.toBase36`

```ts
toBase36(num: number | string): string
```

Base 36 of a number, or of an all-digit string, which stays exact beyond 2^53. `sh.toBase36(1000)` is `"rs"`.

```js
ctdls.identifier = "site_" + sh.toBase36(postId);
```

#### `sh.decodeHtmlEntities`

```ts
decodeHtmlEntities(str: string): string
```

Turns HTML entities such as `&amp;` back into text. It uses `innerHTML` internally, so a page that enforces Trusted Types can refuse it when the script runs in the page's own JavaScript.

```js
ctdls.title = sh.decodeHtmlEntities(rawTitle);
```

#### `sh.log`

```ts
log(...args: unknown[]): void
```

`console.log` with a `tagAppExt:` prefix.

```js
sh.log("title", ctdls.title);
```

### SPA watcher

#### `sh.watchSPA`

```ts
watchSPA(handler: SpaHandler, opts?: SpaOptions): { trigger(ms?: number): void; stop(): void }
```

Runs the handler for the current page and again on every SPA navigation, feed card change and dialog close, and commits what it returns to the overlay. Top frame only: in an iframe it warns and returns an inert handle. The types are in [section 7](#7-full-typescript-reference).

```js
sh.watchSPA(({ url, target }) => {
  if (!target) return null;
  return { identifier: "x_" + sh.getUniqueIdFromString(url.href), title: target.textContent ?? "", url: url.href };
}, { itemSelector: "article" });
```

**Managed completion.** Calling `sh.watchSPA` makes the script run *managed*: TagApp no longer refreshes the overlay itself when the script returns (the handler's results are the only writes), so the script just returns. In the page's own world the same flag travels with the script's `done` message. A script that never calls it works exactly as before. Once managed, `sh.clickUpdateOrRefresh()` and `sh.SPAContentRefresh()` log a warning and call `sh.setDetails(ctdls)`. Calling `sh.watchSPA` again stops the earlier watcher.

**The handler** gets `{ url, target, key, signal, trigger }` and may be `async`:

- `url`: the current `URL`.
- `target`: what `itemSelector` or `pick` chose, or `null`.
- `key`: the target's logical identity (see `key` below), or `null`.
- `signal`: aborted when the run is stale: another route, another key, the dialog opened, `stop()` or `trigger()`. Pass it to `fetch` and `sh.waitFor`.
- `trigger(ms?)`: asks for a fresh run after `ms` (default `0`). Use it when the data you waited for has arrived.

**What the handler returns:**

| Return | Effect |
| --- | --- |
| a details object | `sh.setDetails(details)`; identical details are not sent twice |
| `"pending"` | keeps what the overlay shows only if it was shown for the same `key`; otherwise clears it. Nothing re-runs by itself afterwards: call `trigger(ms)` when the details are ready. |
| `null` | clears the overlay (once) |
| `undefined` | does nothing |

Anything else is logged and ignored. A handler that throws is logged (console prefix `tagAppExt:`) and commits nothing; the next run works normally.

**Options** (`SpaOptions`):

| Option | Default | Meaning |
| --- | --- | --- |
| `itemSelector` | none | A feed's card selector. Turns on card locking: pressing a card (outside `<tag-app-overlay>`) keeps it as the target, scrolling releases it, and with no lock the card nearest the viewport centre is the target. |
| `pick({ url, locked })` | none | Route-aware choice of the target. `locked()` is the pressed card, else the visible card nearest the centre (`null` without `itemSelector`). Return the element for a detail route and `locked()` for the feed. |
| `key(target, url)` | the URL, plus the element when there is a target | Stable logical identity of the target, such as a post id. A virtualised feed that recycles elements then does not look like a new item, and `"pending"` knows which item it keeps. |
| `debounce` | `250` | Milliseconds a change must settle before the handler runs. |
| `interval` | `1000` | Milliseconds between the cheap checks that catch what events miss; `0` turns them off. |
| `observe` | off | Re-check on DOM changes: `true` watches the body, a selector watches that element. A re-check runs the handler only when the URL or `key` changed. |
| `pauseWhenModalOpen` | `true` | No run and no commit while the clip dialog is open; one fresh run when it closes. |

**Navigation** is detected through `window.navigation` (where it exists), `popstate`, `hashchange` and a cheap check of `location.href` on the `interval`, because a user script cannot patch the page's `history.pushState`. A change of URL or `key` stops the running handler at once (its `signal` aborts) and schedules one fresh run after `debounce`. Before committing, a run checks that it is still current, that the dialog is closed and that the page has not moved on; otherwise its result is dropped. The returned `trigger(ms)` runs the handler even when nothing changed; `stop()` removes every listener, timer and observer and leaves the overlay as it is.

### Iframe bridge

For aggregator pages that embed a player from another site. A script on the embed host (a site with **Run in iframes too** on) publishes public media details; a script on the aggregator listens and decides what to show with `sh.setDetails`. Nothing secret is sent. Messages use their own namespace (`TAG_APP_IFRAME`), separate from the page-world bridge. Recipe 4 above shows both sides.

#### `sh.iframe.publish`

```ts
iframe.publish(data: IframeData, opts?: IframePublishOpts): { update(next: IframeData): void; clear(): void; stop(): void }
```

From an embedded page: publishes public media details (`url`, `title`, `identifier`, `cover`, `contentUrl`, `contentUrls`, `extraData`, `duration`, `width`, `height`) to the top page's `sh.iframe.listen`, and keeps retrying (for about 30 seconds) until a listener acknowledges, so load order does not matter. It also works through nested frames: a listener several frames up is reached. URLs must be `http(s)`, unknown keys are dropped and a wrong type throws a `TypeError`. By default it posts to the top page with target origin `"*"`, so one embed script serves every aggregator; `parentHosts` or `parentOrigins` restrict it to those top pages. It obeys control messages only from the top page. Inside an iframe only: elsewhere it warns and is inert.

```js
const pub = sh.iframe.publish({ contentUrl: video.currentSrc, title: document.title });
```

#### `sh.iframe.listen`

```ts
iframe.listen(
  onChange: (latest: IframeMessage, all: IframeMessage[]) => void,
  opts: IframeListenOpts,
): { entries(): IframeMessage[]; ping(): void; stop(): void }
```

In the aggregator page: receives what embedded frames publish. **`hosts`, `origins` or `allowAnyOrigin: true` is required** and `listen` throws without one, so a stray ad iframe cannot inject details. `hosts` are `"example.com"`, `"*.cdn.net"` (subdomains, not the bare domain) or `"host:8080"`; `origins` are exact. The opaque `"null"` origin of a sandboxed frame is refused unless `allowAnyOrigin` and `allowOpaqueOrigin` are both set. `channel` separates unrelated publishers and listeners on one page.

`onChange` gets the latest message and every current entry. A message is `{ data, meta }` where `data` is `null` once the frame cleared, left or reloaded, and `meta` is `{ channel, origin, host, sessionId, revision, source, iframe, depth }`: `meta.iframe` is the page's own `<iframe>` element holding the publisher (even for a grandchild frame), handy to pick the visible embed. Entries are dropped when their iframe loads again or leaves the document, and the new document is asked to announce itself. Top frame only.

```js
sh.iframe.listen((msg, all) => sh.setDetails(msg.data && { ...msg.data, identifier: "x_1" }), { hosts: ["streamhost.com", "*.cdn.net"] });
```

#### `sh.iframe.wait`

```ts
iframe.wait(opts: IframeWaitOpts): Promise<IframeMessage | null>
```

Resolves with the first accepted message that passes `filter`, then stops listening. Resolves `null` on timeout (default `10000` ms) or abort, and rejects when `listen` would throw. It has the same checks as `listen`. **For pages with a single embed only**: use `sh.iframe.listen` for several embeds or swapped mirror tabs. Top frame only.

```js
const msg = await sh.iframe.wait({ hosts: ["streamhost.com"], timeout: 8000 });
```

## 4. Galleries and script groups

### Galleries (`direct-gallery`)

For a post with several images or videos, set `ctdls.downloadType = "direct-gallery"` and put the slide URLs, in order, in `ctdls.contentUrls` (`string[] | undefined`). Set `ctdls.cover` to one of them (usually the first):

```js
ctdls.downloadType = "direct-gallery";
ctdls.contentUrls = [...document.querySelectorAll(".gallery img")].map((img) => img.src);
ctdls.cover = ctdls.contentUrls[0];
```

The same fields work in the object a `sh.watchSPA` handler returns.

- Use full, plain URLs. `$Key` constants are never expanded in `contentUrls`, and the edit modal refuses a slide URL containing `$`.
- Leave `contentUrls` unset for anything that is not a gallery. An empty list is not saved.
- The edit modal has a collapsed "Gallery items" section under "More fields": open it to pick the cover slide, remove a slide or edit its URL. The cover follows its slide when it is removed or edited.
- A gallery is downloaded as plain files (no yt-dlp), so presets are hidden for it.

### Script groups (`ctdls.groups`)

Set `ctdls.groups` to a list of group **titles** to start a new item in those groups:

```js
ctdls.groups = ["Some Channel", "Watch Later"];
```

- Titles are matched to existing groups ignoring case and surrounding spaces. A title with no matching group is created when the item is saved (an empty group, and the item's cover becomes its cover). Nothing is created just by visiting a page, and the new groups appear under **Selected** so the user can remove them before saving.
- It applies automatically only to items that are not saved yet. An item already in the library keeps its own groups, so scripts never undo what the user chose; instead `ctdls.groups`, `defaultTags`, `rawTags` and `tagCandidates` show up as suggestions there (a missing group is created on save if the user picks it).
- To create a group by hand, type its name on the Side Panel’s **Groups** tab or in **Add to group…**. Save to create it.
- Blank titles and duplicates are ignored. Use titles, not ids (ids are generated).
- Works in local and remote mode. If creating a group fails (for example the server is down) the save stops and an error is shown.

## 5. Execution modes

### User script world (the default)

TagApp registers each site's script with Chrome's user scripts API. It runs on the site's pages (its hosts, filtered by `matchPatterns`) in a separate JavaScript world: it sees the page's DOM but not the page's own variables, and the page's Content Security Policy does not apply to it. `ctdls` and `sh` are parameters of the script.

**Allow User Scripts.** Chrome runs user scripts only when you allow it: open `chrome://extensions`, click **Details** on TagApp and turn on **Allow User Scripts** (Chrome 138 or later). Until then site scripts do not run; the Supported Sites page and the overlay say so. Sites with a blank script still get the overlay.

### Run in the page's JavaScript (main world, optional, per site)

By default the script cannot see the page's own variables. Switch on **Run in the page's JavaScript** in the site's settings and it runs in the page's own world instead, so `window.__INITIAL_STATE__` and the like are readable.

- `ctdls` and `sh` work the same, including `sh.watchSPA`, `sh.setDetails` and `sh.iframe.*`. The legacy `sh.clickUpdateOrRefresh()`, `sh.SPAContentRefresh()` and `sh.clickRemove()` do not return anything, as before.
- The price: the page can see your script, its option values and what it reads, can tamper with it, and its Content Security Policy (and Trusted Types) apply to what the script does, so `sh.decodeHtmlEntities` may fail on such pages.
- Details still reach the overlay through the extension, which stays in its own world. Hooks are not affected and still run in the separate world.
- Use it only for sites that need it.

### Iframes (optional, per site)

By default the script runs only in the tab's top page. Switch on **Run in iframes too** and it also runs inside iframes of the site's hosts and path patterns, whatever page embeds them (an embedded video player, say).

- The TagApp overlay stays on the top page only, so inside an iframe `sh.clickUpdateOrRefresh()`, `sh.SPAContentRefresh()` and `sh.clickRemove()` do nothing, `sh.setDetails`, `sh.watchSPA` and `sh.iframe.listen` warn and do nothing, `sh.isOverlayOpen()` is `false`, and a thrown error shows only in the console. The details your script finds there are not shown in the overlay.
- Check `sh.isIframe()` to tell where you are, and hand data up with `sh.iframe.publish` ([Recipe 4](#recipe-4-aggregator-page-with-an-iframe-host)); the aggregator's script listens with `sh.iframe.listen`.
- Opening the iframe's URL as its own tab works as before, overlay included.
- A frame of the same site inside a top page of the same site runs the script in both, each with its own `ctdls`.
- `about:blank`, `srcdoc` and `blob:` frames are never matched: only frames whose own URL is on the site's hosts.
- Works with **Run in the page's JavaScript**.

### External userscripts and the DOM bridge

A userscript manager (Tampermonkey and the like) can do the site script's job. Give the site in TagApp a blank script (it still gets the overlay, even with **Allow User Scripts** off), then let your userscript write the item details and tell the overlay to load them:

```js
// ==UserScript==
// @match  https://example.com/watch/*
// ==/UserScript==
const details = {
  site: "Example",                       // the site's name in TagApp
  title: document.title,
  identifier: `example.com_${location.pathname.split("/").pop()}`,
  url: location.href,
  defaultTags: ["Site:Example"],
  cover: document.querySelector("meta[property='og:image']")?.content,
};
let el = document.getElementById("TagAppContentDetails");
if (!el) {
  el = document.createElement("script");
  el.type = "application/json";
  el.id = "TagAppContentDetails";
  document.documentElement.append(el);
}
el.textContent = JSON.stringify(details);
// The overlay may mount a moment after the page loads; it also reads the details when it mounts.
document.querySelector("tag-app-overlay")?.shadowRoot?.querySelector("#loadAndRefresh")?.click();
```

The details have the `SiteContentDetails` shape ([section 7](#7-full-typescript-reference)). These ids are a stable interface, which the extension keeps working:

| Element | Direction | Purpose |
| --- | --- | --- |
| `<script id="TagAppSiteData">` | overlay to page | The site's `SiteData` JSON, with your settings applied. |
| `<script id="TagAppContentDetails">` | page to overlay | The `SiteContentDetails` JSON. Write it, then click `#loadAndRefresh`. |
| `#loadAndRefresh` (hidden input in the open shadow root of `<tag-app-overlay>`) | page to overlay | The overlay loads the details. |
| `#remove` (same shadow root) | page to overlay | Hides the overlay. |
| `data-modal-open="true"` on `<tag-app-overlay>` | overlay to page | The update or confirm dialog is open. Absent otherwise. `sh.isOverlayOpen()` reads it. |

## 6. Site hooks

Each site has six optional hooks: `beforeAdd`, `afterAdd`, `beforeUpdate`, `afterUpdate`, `beforeRemove` and `afterRemove`. Each has its own on/off switch in **Your settings**, once it has code; a hook that is off, empty or only whitespace is ignored completely. The before hooks start from a template that ends in `return true;`: only returning exactly `true` lets the action go ahead.

Hooks run only while **Settings > Site scripts > Run site hooks** is on. Off: no hook runs and nothing is blocked.

### Which hook fires

| Action | Hooks | Where |
| --- | --- | --- |
| Saving a new item in the clip overlay | `beforeAdd`, `afterAdd` | on the page |
| Saving an item that is already in the library, in the overlay | `beforeUpdate`, `afterUpdate` | on the page |
| Remove in the overlay | `beforeRemove`, `afterRemove` | on the page |
| Editing one item in the library | `beforeUpdate`, `afterUpdate` | library |
| Bulk tag update (and Show in / Hide from library on a group page) | `beforeUpdate`, `afterUpdate` per item | library |
| Remove, bulk remove | `beforeRemove`, `afterRemove` per item | library |
| Deleting a group together with its items | `beforeRemove`, `afterRemove` per item | library |

Nothing else fires a hook (tag rename and merge, group join, leave, merge, ungroup, restore, repair). In the library an item's site is its `scraper`, looked up in the current profile's sites; an item whose site has no such hook runs none. The after hook of a save follows what really happened: if another tab saved the item in between, a save the overlay thought was new runs `afterUpdate`, and the other way round.

### Where hooks run (page and library)

- **On the page** a hook runs in the tab, in the same world as a user-world site script (the page's DOM and cookies, not its JavaScript, exempt from its Content Security Policy), even for a site that runs its script in the page's JavaScript. It needs "Allow User Scripts" ([section 5](#5-execution-modes)); without it a before hook blocks with that message and an after hook shows it as a warning. Hooks fired from the overlay always run on the page.
- **In the library** a hook runs in a confined JavaScript interpreter (`psychoscript`) inside the extension page, also in remote mode.

`beforeUpdate`, `afterUpdate`, `beforeRemove` and `afterRemove` run **both** on the page and in the library (`afterAdd` can too, when a library save finds the item gone and creates it). In these, guard any DOM or `sh` use (except `sh.options`) with `if (data.context === "page")`.

**Available in library hooks:**

- `sh.options`.
- `fetch`, not limited by CORS, with `{ signal }`. The browser drops forbidden request headers such as `Cookie`, `User-Agent`, `Referer` and `Origin`. The response has `status`, `ok`, `headers`, `text()`, `json()`, `bytes()`, `arrayBuffer()` and a readable `body`; `blob()` and `formData()` throw. The signal stops the wait for the response, not the reading of its body afterwards.
- `AbortController` and `AbortSignal`, including `AbortSignal.timeout`, `AbortSignal.any` and `AbortSignal.abort`. The default reasons are an `Error` named `AbortError` or `TimeoutError`.
- `setTimeout` and `clearTimeout`.
- `console`. The lines reach the browser console when the hook ends, so a hook that times out prints none.
- Modern JavaScript built-ins: `URL` (with `URL.parse` and `URL.canParse`), `URLSearchParams`, `Headers`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `structuredClone`, `crypto.randomUUID`, `crypto.getRandomValues`, `Map`, `Set`, `RegExp` and typed arrays.

**Not available in library hooks:**

- No DOM, no `window`, no `sh` helpers, no extension APIs.
- No `setInterval`, `FormData`, `Blob`, `Request`, `Response`, `DOMParser`, `WebSocket`, `crypto.subtle`, `Intl`, `eval`, `new Function`, `Proxy`, `Reflect`, `#private` class fields, or `new` on a plain function (use a class).
- `fetch`, `setTimeout`, `clearTimeout`, `AbortController` and `AbortSignal` are not properties of `globalThis`: call them by their bare names.

Page hooks get a small `sh` with `sh.options` and the helpers that need no item: `sleep`, `toBase36`, `getUniqueIdFromString`, `getQueryParam`, `getQueryParams`, `getMicroData`, `getOgImage`, `decodeHtmlEntities`, `log`, `waitFor` and `clickRemove`. The overlay helpers (`setDetails`, `watchSPA`, `iframe.*`, `isIframe`, `isOverlayOpen`, `clickUpdateOrRefresh`, `SPAContentRefresh`) are left out: they would reload the overlay in the middle of a save.

### Input

The hook's text is the body of an `async` function. It gets `data` and `sh` (in the library `sh` holds only `sh.options`):

```ts
type data = {
  context: "page" | "library";
  siteData: SiteData;
  contentDetails: ContentWebType; // the item being saved (as it will be saved) or removed
  previous?: ContentWebType; // update hooks only: the item as stored before the edit
};
```

Page and library hooks, including bulk actions, expand `$Key` in the hook body when **Shorten URLs when saving** is on. They use the same text replacement as site scripts. A local hook reads the profile's settings. A remote hook reads the server's settings, and an open clip overlay checks for updates when a hook runs. `data.siteData` is the site with your settings applied; its code still has `$Key` as written.

### The return value

- **Before hooks** let the action go ahead only when they `return true` within 10 seconds without throwing. No `return`, `false`, any other value (`1`, `"true"`), an error, a syntax error or a timeout all block the action, and TagApp shows which hook of which site blocked it and why.
- `beforeAdd` and `beforeUpdate` may change `data.contentDetails` in place and then `return true`; the changed item is what gets saved. If the result is not a valid item, or its `id` changed, the action is blocked with the reason. Changes made by `beforeRemove` are ignored.
- **After hooks**: the return value is ignored. An error or timeout is shown as a warning and changes nothing.
- In the library a timeout stops the hook and aborts its requests. On the page it cannot stop a script that is still running: it keeps running until it ends or the tab is reloaded.

```js
// beforeAdd: refuse items without a cover, tag the rest
if (!data.contentDetails.cover) return false;
data.contentDetails.tags.push("Has:Cover");
return true;
```

### Bulk actions

Bulk remove and bulk tag update run the hook of each item whose site has it, at most 8 at once. A toast shows the progress with a **Cancel** button: Cancel stops the items not checked yet; items already done stay done. Blocked items are skipped and the rest go ahead; at the end one message says how many were done and lists the titles of the blocked ones. Deleting a group with its items runs every `beforeRemove` first; if any blocks (or you cancel), nothing is deleted and the message names the items that blocked it.

## 7. Full TypeScript reference

### Site data and items

```ts
type SiteData = {
  id?: string | undefined;
  version?: string | undefined;
  name: string;
  hosts: string[];
  script: string;
  // Six optional hooks, each with an on/off toggle (absent = off); off, empty or blank = ignored.
  beforeAdd?: string | undefined;
  beforeAddEnabled?: boolean | undefined;
  afterAdd?: string | undefined;
  afterAddEnabled?: boolean | undefined;
  beforeUpdate?: string | undefined;
  beforeUpdateEnabled?: boolean | undefined;
  afterUpdate?: string | undefined;
  afterUpdateEnabled?: boolean | undefined;
  beforeRemove?: string | undefined;
  beforeRemoveEnabled?: boolean | undefined;
  afterRemove?: string | undefined;
  afterRemoveEnabled?: boolean | undefined;
  matchPatterns?: string[] | undefined;
  // true = run the script in the page's own JavaScript world (absent = off).
  mainWorld?: boolean | undefined;
  // true = also run the script in matching iframes; the overlay stays in the top frame (absent = off).
  allFrames?: boolean | undefined;
  download?:
    | {
        presets: {
          label: string;
          value: string;
        }[];
        defaultPreset: {
          label: string;
          value: string;
        };
      }
    | undefined;
  options?: SiteOption[] | undefined;
};

// Every option also has a key, a label and an optional description.
type SiteOption = { key: string; label: string; description?: string | undefined } & (
  | { type: "switch"; default: boolean }
  | { type: "text"; default: string }
  | { type: "number"; default: number; min?: number | undefined; max?: number | undefined }
  | { type: "choice"; default: string; choices: { label: string; value: string }[] }
);

type ContentWebType = {
  id: string;
  title: string;
  tags: string[];
  extraData: string;
  url: string;
  scraper: string;
  added: number;
  lastUpdated: number;
  cover?: string | undefined;
  groups?: string[] | undefined;
  download?:
    | {
        type: string;
        flags?:
          | {
              label: string;
              value: string;
            }
          | undefined;
      }
    | undefined;
  contentUrl?: string | undefined;
  contentUrls?: string[] | undefined;
};

interface SiteContentDetails {
  downloadType?: string;
  site: string;
  title: string;
  cover?: string;
  identifier: string;
  url: string;
  defaultTags: string[];
  contentUrl?: string;
  contentUrls?: string[]; // gallery slide URLs, see section 4
  extraData?: string;
  groups?: string[]; // group titles, see section 4
  scope?: string; // defaults to site
  rawTags?: string[]; // un-namespaced source tags/genres
  tagCandidates?: string[]; // formatted Parent:Value candidates
}
```

### Helper types

The named types the `sh.*` signatures use:

```ts
@@HELPER_TYPES@@
```
