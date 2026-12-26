// Reddit SFW (New Shreddit): galleries & crossposted galleries (direct-gallery), v.redd.it direct-stream + native image/GIF/video.
// Use a single `Best: ""` preset or your usual video download presets.

const BASE = "https://www.reddit.com";
const REDDIT_HOST_RE = /(^|\.)(?:reddit\.com|redd\.it|redditmedia\.com)$/i;
const COMMENTS_PATH_RE = /^\/(?:(?:r|u|user)\/[^/]+\/)?comments\/([a-z0-9]+)(?:\/|$)/i;
const GALLERY_PATH_RE = /^\/gallery\/([a-z0-9]+)(?:\/|$)/i;
// preview.redd.it/<slug>-v0-<id>.<ext>, preview.redd.it/<id>.<ext>, i.redd.it/<id>.<ext>
const IREDD_RE = /^https?:\/\/(?:preview|i)\.redd\.it\/(?:[^/?#]*-v\d+-)?([a-z0-9]+)\.(jpe?g|png|gif|webp)(?:[?#]|$)/i;
const VREDD_RE = /^https?:\/\/v\.redd\.it\/([a-z0-9]+)\//i;
const EXPIRING_RE = /[?&](?:s|a)=/i;
const VIDEO_SEL = "shreddit-player, shreddit-player-2, shreddit-player-static, shreddit-player-static-hlsjs";
const IMG_SEL = "img[data-post-media-primary], img.preview-img, shreddit-aspect-ratio img.media-lightbox-img";
const PLAYER_HYDRATE_MS = 5000;
const PLAYER_POLL_MS = 500;
const MEDIA_RETRY_MS = 400;
const MEDIA_MAX_RETRIES = 5;

const attr = (el, ...names) => names.map((n) => el.getAttribute(n)).find(Boolean) || "";
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const elSrc = (el) => (el?.getAttribute("src") ? el.src || el.getAttribute("src") : "");
const normExt = (e) => e.toLowerCase().replace(/^jpeg$/, "jpg");
const parseUrl = (u, base = location.href) => { try { return u ? new URL(u, base) : null; } catch { return null; } };
const isRedditHost = (u) => Boolean(u && REDDIT_HOST_RE.test(u.hostname));
const postPath = (u) => {
  const url = u instanceof URL ? u : parseUrl(u);
  if (!isRedditHost(url)) return null;
  const g = url.pathname.match(GALLERY_PATH_RE);
  if (g) return { kind: "gallery", id: g[1].toLowerCase() };
  const c = url.pathname.match(COMMENTS_PATH_RE);
  return c ? { kind: "comments", id: c[1].toLowerCase() } : null;
};
const parseSrcset = (s) => (s || "").split(/,\s+/).map((e) => e.trim().split(/\s+/)).filter(([u]) => u);

// Widest preview from srcset, else img.src
const highestRes = (img) => {
  if (!img) return "";
  const best = parseSrcset(img.getAttribute("srcset"))
    .map(([u, d]) => ({ u, w: Number.parseFloat(d) || 0 }))
    .sort((a, b) => b.w - a.w)[0];
  return (best?.w ? best.u : "") || elSrc(img) || best?.u || "";
};

const playerSources = (el) =>
  [...el.querySelectorAll("source")].map(elSrc).concat(el.getAttribute("src") || "").filter(Boolean);

const videoUrl = (sources) =>
  sources.find((u) => !/\.m3u8(?:[?#]|$)/i.test(u) && /\.mp4(?:[?#]|$)|[?&]format=mp4\b/i.test(u)) || "";

const withExpiring = (details) =>
  details.contentUrl && EXPIRING_RE.test(details.contentUrl)
    ? { ...details, defaultTags: [...(details.defaultTags || []), "local:expiring"] }
    : details;

const original = (u) => {
  const m = String(u || "").trim().match(IREDD_RE);
  return m ? `https://i.redd.it/${m[1]}.${normExt(m[2])}` : "";
};

const domGallery = (post) => {
  const slides = [...(post.querySelector("gallery-carousel")?.querySelectorAll("li") || [])];
  const urls = slides.map((li) => {
    const img = li.querySelector("img.media-lightbox-img") || li.querySelector("img");
    if (!img) return "";
    return ["src", "data-lazy-src", "srcset", "data-lazy-srcset"]
      .flatMap((n) => parseSrcset(img.getAttribute(n)).map(([u]) => u))
      .map(original)
      .find(Boolean) || "";
  });
  return urls.length && urls.every(Boolean) ? urls : null;
};

const galleryOf = (d) => {
  const items = d?.gallery_data?.items;
  if (!Array.isArray(items) || !items.length) return null;
  const urls = items.map(({ media_id: id }) => {
    const m = d.media_metadata?.[id];
    if (!id || m?.status !== "valid") return "";
    const ext = String(m.m || "").match(/^image\/([a-z0-9]+)$/i)?.[1];
    return ext ? `https://i.redd.it/${id}.${normExt(ext)}` : "";
  }).filter(Boolean);
  return urls.length ? { id: String(d.id || "").toLowerCase(), urls } : null;
};

// Bounded LRU cache for .json crosspost/gallery lookups (avoids re-fetching after modal close)
const resolved = new Map();
const inflight = new Map();
const cacheSet = (k, v) => {
  if (resolved.has(k)) resolved.delete(k);
  else if (resolved.size >= 100) resolved.delete(resolved.keys().next().value);
  resolved.set(k, v);
};
const resolvePost = (href, onDone) => {
  if (resolved.has(href)) return resolved.get(href);
  if (inflight.has(href)) {
    inflight.set(href, onDone);
    return null;
  }
  inflight.set(href, onDone);
  (async () => {
    let dest = href;
    let gallery = null;
    let failed = false;
    try {
      let url = parseUrl(href);
      if (url) dest = url.href;
      for (let i = 0; i < 3; i++) {
        const p = postPath(url);
        if (!p) break;
        const res = await fetch(`${location.origin}/comments/${p.id}.json?raw_json=1`, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) {
          failed = true;
          break;
        }
        const d = (await res.json())[0]?.data?.children?.[0]?.data;
        const parent = d?.crosspost_parent_list?.[0];
        gallery = galleryOf(parent) || galleryOf(d);
        const nextRaw = parent?.url || d?.url;
        if (gallery || !nextRaw) break;
        const next = parseUrl(nextRaw, url.href);
        if (!next || postPath(next)?.id === p.id) break;
        url = next;
        dest = url.href;
      }
    } catch {
      failed = true;
      dest = parseUrl(href)?.href || href;
    }
    if (!failed) cacheSet(href, { dest, gallery });
    const notify = inflight.get(href);
    inflight.delete(href);
    if (!failed) notify?.();
  })();
  return null;
};

// Track first-seen timestamp per unhydrated player (elapsed-time bound instead of fixed retry count)
const playerSeenAt = new WeakMap();
// Track bounded retry attempts when a media post hasn't rendered its image or player yet
const mediaRetries = new WeakMap();

const classify = (post, trigger, signal) => {
  if (!post) return null;
  const type = attr(post, "post-type").toLowerCase();
  if (["text", "self", "poll"].includes(type)) return null;

  const permUrl = parseUrl(attr(post, "permalink"), BASE);
  const fullPermalink = permUrl?.href || "";
  if (!fullPermalink) return null;

  const postId = (attr(post, "id").match(/^t3_([a-z0-9]+)/i)?.[1] || postPath(permUrl)?.id || "").toLowerCase();
  const pagePost = postPath(location.href);
  if (pagePost?.kind === "comments" && postId && postId !== pagePost.id) return "pending";
  const title = clean(attr(post, "post-title", "title")) || clean(post.querySelector("h1, h2, h3")?.textContent);
  const subName = attr(post, "subreddit-name");
  const sub = attr(post, "subreddit-prefixed-name") || (subName ? `r/${subName}` : "");
  const author = attr(post, "author");
  const flair = clean(post.querySelector(':scope > [slot="post-flair"]')?.textContent);
  const tagCandidates = [
    author && author !== "[deleted]" && `User:${author}`,
    sub.startsWith("r/") && `Subreddit:${sub.slice(2)}`,
  ].filter(Boolean);
  const href = attr(post, "content-href", "url");
  const hrefUrl = parseUrl(href);
  const hrefInfo = postPath(hrefUrl);
  const xId = hrefInfo && hrefInfo.id !== postId ? hrefInfo.id : "";

  const extra = [sub && `Subreddit: ${sub}`, author && author !== "[deleted]" && `Author: u/${author}`, `Source: ${fullPermalink}`].filter(Boolean).join("\n\n");
  const reddit = (id, url) => ({
    site: "Reddit",
    identifier: id ? `reddit_${id}` : `reddit_${sh.getUniqueIdFromString(url)}`,
    url,
    title: title || postId,
    defaultTags: ["Site:Reddit"],
    extraData: `\n${extra}`,
    scope: sub ? `Reddit/${sub}` : "Reddit",
    rawTags: flair ? [flair] : [],
    tagCandidates,
  });
  const gallery = ({ id, urls }) => {
    const base = id && id !== postId
      ? { ...reddit(id, `${BASE}/comments/${id}`), tagCandidates: [] }
      : reddit(postId, fullPermalink);
    return { ...base, downloadType: "direct-gallery", contentUrls: urls, cover: urls[0] };
  };

  if (type === "gallery" || post.querySelector("gallery-carousel") || hrefInfo?.kind === "gallery") {
    const owner = xId ? (hrefInfo?.kind === "gallery" ? xId : "") : postId;
    const urls = (!xId || owner) && domGallery(post);
    if (urls) return gallery({ id: owner, urls });
    const r = resolvePost(xId ? href : fullPermalink, () => trigger(0));
    if (!r) return "pending";
    return r.gallery ? gallery(r.gallery) : null;
  }

  if (xId && hrefInfo?.kind === "comments") {
    const r = resolvePost(href, () => trigger(0));
    if (!r) return "pending";
    if (r.gallery) return gallery(r.gallery);
    if (!isRedditHost(parseUrl(r.dest))) return null;
  } else if (type === "link" && href && !isRedditHost(hrefUrl)) {
    return null;
  }

  const box = post.querySelector('div[slot="post-media-container"]') || post;
  const base = reddit(postId, fullPermalink);

  const player = box.querySelector(VIDEO_SEL);
  if (player) {
    const sources = playerSources(player);
    const preview = player.getAttribute("preview") || "";
    const vreddId = [...sources, preview].map((u) => u.match(VREDD_RE)?.[1]).find(Boolean);
    const cover = player.getAttribute("poster") || elSrc(box.querySelector(IMG_SEL)) || undefined;
    if (vreddId) {
      return {
        ...base,
        downloadType: "direct-stream",
        contentUrl: `https://v.redd.it/${vreddId}/HLSPlaylist.m3u8`,
        ...(cover ? { cover } : {}),
      };
    }
    if (!sources.length) {
      const firstSeen = playerSeenAt.get(player) ?? Date.now();
      playerSeenAt.set(player, firstSeen);
      if (Date.now() - firstSeen < PLAYER_HYDRATE_MS) {
        const retry = setTimeout(() => trigger(0), PLAYER_POLL_MS);
        signal?.addEventListener("abort", () => clearTimeout(retry), { once: true });
        return "pending";
      }
    }
    const direct = videoUrl(sources);
    if (direct && cover) {
      return withExpiring({ ...base, downloadType: "direct", contentUrl: direct, cover });
    }
    return { ...base, downloadType: "yt-dlp", ...(cover ? { cover } : {}) };
  }

  const img = box.querySelector(IMG_SEL);
  const contentUrl = highestRes(img);
  if (!contentUrl) {
    const attempts = mediaRetries.get(post) ?? 0;
    if (attempts < MEDIA_MAX_RETRIES) {
      mediaRetries.set(post, attempts + 1);
      const retry = setTimeout(() => trigger(0), MEDIA_RETRY_MS);
      signal?.addEventListener("abort", () => clearTimeout(retry), { once: true });
      return "pending";
    }
    return null;
  }
  return withExpiring({ ...base, downloadType: "direct", contentUrl, cover: elSrc(img) || contentUrl });
};

sh.watchSPA(({ target, trigger, signal }) => {
  return classify(target, trigger, signal);
}, {
  itemSelector: "shreddit-post",
  pick: ({ url, locked }) => {
    const pagePost = postPath(url);
    if (pagePost) {
      const byId = document.getElementById(`t3_${pagePost.id}`);
      if (byId) return byId;
      const posts = [...document.querySelectorAll("shreddit-post")];
      return posts.find((p) => postPath(parseUrl(attr(p, "permalink"), BASE))?.id === pagePost.id) || null;
    }
    return locked();
  },
  key: (post) => post ? attr(post, "id", "permalink") || null : null,
});
