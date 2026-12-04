const origin = "https://www.facebook.com";
const hosts = new Set(["www.facebook.com", "m.facebook.com", "facebook.com"]);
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

const permalink = parsePermalink(new URL(location.href));
if (!permalink) return;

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

function matches(link) {
  const item = linkedItem(link);
  return item?.id === permalink.id && (item.kind === permalink.kind || permalink.kind === "post");
}

function title(...values) {
  return values.map((value) => value?.replace(/\s*\|\s*Facebook$/i, "").trim())
    .find((value) => value && !/^(?:Facebook|Log in(?: or sign up)?(?: to view)?|Page not found)$/i.test(value));
}

const media = await sh.waitFor(() => {
  if (!matches(location.href)) return null;

  const scope = [...document.querySelectorAll('article, [role="article"]')].find((article) =>
    [...article.querySelectorAll("a[href]")].some((link) => matches(link.href)));
  const metadataMatches = matches(meta("url"))
    || matches(document.querySelector('link[rel="canonical"]')?.href);
  const cover = metadataMatches ? photoUrl(meta("image")) : undefined;
  const metadataTitle = metadataMatches ? title(meta("title"), meta("description")) : undefined;
  const message = scope?.querySelector('[data-ad-preview="message"]')?.textContent;
  const video = (scope ?? (permalink.kind === "video" ? document : null))?.querySelector("video");
  const videoMetadata = metadataMatches && (meta("video") || meta("video:url")
    || meta("video:secure_url") || meta("type")?.startsWith("video"));

  if (video || videoMetadata || (permalink.kind === "video" && cover && metadataTitle)) {
    return { kind: "yt-dlp", cover: photoUrl(video?.poster) || cover, title: title(message, metadataTitle) };
  }

  if (permalink.kind === "photo" && cover) {
    return { kind: "direct", photos: [cover], title: metadataTitle };
  }

  const photoScope = scope ?? (permalink.kind === "photo"
    ? document.querySelector('[role="dialog"]') ?? document.querySelector('main, [role="main"]')
    : null);
  const photos = [...new Set([...(photoScope?.querySelectorAll('a[href] img') ?? [])]
    .filter((img) => {
      const item = linkedItem(img.closest("a")?.href);
      return item?.kind === "photo" && (permalink.kind === "post" || item.id === permalink.id);
    })
    .map((img) => photoUrl(img.currentSrc || img.src))
    .filter(Boolean))];
  if (photos.length) {
    return { kind: photos.length === 1 ? "direct" : "direct-gallery", photos, title: title(message, metadataTitle) };
  }

  return null;
}, { timeout: 5000 });
if (!media || !matches(location.href)) return;

ctdls.identifier = `fb_${permalink.id}`;
ctdls.url = permalink.url;
ctdls.title = media.title || title(document.title) || `Facebook ${permalink.kind} ${permalink.id}`;
ctdls.cover = media.cover || media.photos?.[0];
ctdls.downloadType = media.kind;
if (media.kind === "direct") ctdls.contentUrl = media.photos[0];
if (media.kind === "direct-gallery") ctdls.contentUrls = media.photos;
