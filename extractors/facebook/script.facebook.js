const origin = "https://www.facebook.com";
const hosts = new Set(["www.facebook.com", "m.facebook.com"]);
const numericId = /^\d+$/;
const postId = /^(?:\d+|pfbid[A-Za-z0-9]+)$/;

function parsePermalink(url) {
  if (!hosts.has(url.hostname)) return null;
  const path = url.pathname.replace(/\/$/, "") || "/";
  const { searchParams } = url;
  const reel = /^\/reel\/(\d+)$/.exec(path);
  const video = /^\/[^/]+\/videos\/(?:[^/]+\/)?(\d+)$/.exec(path);
  if (reel || video) return { id: (reel || video)[1], kind: "video", url: origin + path };

  if (["/watch", "/watch/live", "/video.php", "/video/video.php"].includes(path)) {
    const id = searchParams.get("v");
    return numericId.test(id ?? "") ? { id, kind: "video", url: origin + "/watch/?v=" + id } : null;
  }

  if (path === "/photo" || path === "/photo.php") {
    const id = searchParams.get("fbid");
    return numericId.test(id ?? "") ? { id, kind: "photo", url: origin + "/photo/?fbid=" + id } : null;
  }

  const photo = /^\/[^/]+\/photos\/(?:[^/]+\/)?(\d+)$/.exec(path);
  if (photo) return { id: photo[1], kind: "photo", url: origin + "/photo/?fbid=" + photo[1] };

  const post = /^\/(?:[^/]+\/posts|groups\/[^/]+\/(?:posts|permalink))\/([^/]+)$/.exec(path);
  if (post && postId.test(post[1])) return { id: post[1], kind: "post", url: origin + path };

  if (path === "/story.php" || path === "/permalink.php") {
    const id = searchParams.get("story_fbid");
    const owner = searchParams.get("id");
    if (postId.test(id ?? "") && numericId.test(owner ?? "")) {
      return { id, kind: "post", url: origin + "/permalink.php?" + new URLSearchParams({ story_fbid: id, id: owner }) };
    }
  }
  return null;
}

function linkedItem(href) {
  if (!href) return null;
  try {
    return parsePermalink(new URL(href, location.href));
  } catch {
    return null;
  }
}

function photoUrl(src) {
  if (!src) return undefined;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && /(?:^|\.)fbcdn\.net$/i.test(url.hostname)
      && /^\/v\/t(?:\d|[a-z])+/i.test(url.pathname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function meta(name) {
  return document.querySelector(`meta[property="og:${name}"]`)?.content?.trim();
}

function matches(link, permalink) {
  const item = linkedItem(link);
  return item?.id === permalink.id && (item.kind === permalink.kind || permalink.kind === "post");
}

function title(...values) {
  return values.map((value) => value?.replace(/\s*\|\s*Facebook$/i, "").trim())
    .find((value) => value && !/^(?:Facebook|Log in(?: or sign up)?(?: to view)?|Page not found)$/i.test(value));
}

function uniqueTags(tags) {
  const seen = new Set();
  return tags.filter((tag) => {
    const key = tag.toLowerCase();
    return key && !seen.has(key) && seen.add(key);
  });
}

function hashtags(text) {
  const runs = text.replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/https?:\/\/\S+/g, " ").matchAll(/(?<![\p{L}\p{M}\p{N}_&/])(?:#[\p{L}\p{M}\p{N}_]+)+/gu);
  return [...runs].flatMap(([run]) => run.slice(1).split("#")).filter((tag) => /[^\p{N}_]/u.test(tag));
}

function pageName(url, scope) {
  const name = /^\/([^/]+)\/(?:posts|videos|photos)\//.exec(url.pathname)?.[1];
  const linked = [...(scope?.querySelectorAll("a[href]") ?? [])]
    .some((link) => belongsTo(scope, link) && link.pathname.replace(/\/$/, "") === `/${name}`);
  return name && linked && !numericId.test(name) ? name : null;
}

const articleSelector = 'article, [role="article"]';

function belongsTo(article, element) {
  return element.closest(articleSelector) === article
    && !element.closest('[aria-label^="Comment by "], [aria-label^="Reply by "]');
}

sh.watchSPA(async ({ url, signal }) => {
  const permalink = parsePermalink(url);
  if (!permalink) return null;
  sh.setDetails(null);

  const media = await sh.waitFor(() => {
    const scope = [...document.querySelectorAll(articleSelector)].find((article) =>
      [...article.querySelectorAll("a[href]")].some((link) =>
        belongsTo(article, link) && matches(link.href, permalink)));
    const metadataUrl = meta("url") || document.querySelector('link[rel="canonical"]')?.href;
    const metadataMatches = matches(metadataUrl, permalink);
    const cover = metadataMatches ? photoUrl(meta("image")) : undefined;
    const metadataTitle = metadataMatches ? title(meta("title"), meta("description")) : undefined;
    const message = [...(scope?.querySelectorAll('[data-ad-preview="message"]') ?? [])]
      .find((element) => belongsTo(scope, element))?.textContent;
    const pageTags = {
      rawTags: uniqueTags(hashtags(message || (metadataMatches && meta("description")) || "")),
      author: pageName(url, scope),
    };
    const video = [...(scope?.querySelectorAll("video") ?? [])]
      .find((element) => belongsTo(scope, element) && element.getClientRects().length);
    const videoMetadata = metadataMatches && (meta("video") || meta("video:url")
      || meta("video:secure_url") || meta("type")?.startsWith("video"));

    if (permalink.kind !== "photo" &&
      (video || videoMetadata || (permalink.kind === "video" && cover && metadataTitle))) {
      return { kind: "yt-dlp", cover: photoUrl(video?.poster) || cover, title: title(message, metadataTitle), ...pageTags };
    }

    if (permalink.kind === "photo" && cover) {
      return { kind: "direct", photos: [cover], title: metadataTitle, ...pageTags };
    }

    const photoScope = scope ?? (permalink.kind === "photo"
      ? document.querySelector('[role="dialog"]') ?? document.querySelector('main, [role="main"]')
      : null);
    const photos = [...new Set([...(photoScope?.querySelectorAll('a[href] img') ?? [])]
      .filter((img) => {
        if (scope && !belongsTo(scope, img)) return false;
        const item = linkedItem(img.closest("a")?.href);
        return item?.kind === "photo" && (permalink.kind === "post" || item.id === permalink.id);
      })
      .map((img) => photoUrl(img.currentSrc || img.src))
      .filter(Boolean))];
    if (photos.length) {
      return { kind: photos.length === 1 ? "direct" : "direct-gallery", photos, title: title(message, metadataTitle), ...pageTags };
    }

    return null;
  }, { timeout: 5000, signal });
  if (!media || signal.aborted) return null;

  return {
    identifier: `facebook_${permalink.id}`,
    url: permalink.url,
    title: media.title || title(document.title) || `Facebook ${permalink.kind} ${permalink.id}`,
    cover: media.cover || media.photos?.[0],
    downloadType: media.kind,
    ...(media.kind === "direct" && { contentUrl: media.photos[0] }),
    ...(media.kind === "direct-gallery" && { contentUrls: media.photos }),
    rawTags: media.rawTags,
    tagCandidates: media.author ? [`User:${media.author}`] : [],
  };
}, { key: (_target, url) => parsePermalink(url)?.id ?? null });
