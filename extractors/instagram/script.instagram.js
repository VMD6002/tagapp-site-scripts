function shortcode(url) {
  return url.pathname.match(/^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)\/?$/)?.[1] ?? null;
}

function uniqueTags(tags) {
  const seen = new Set();
  return tags.filter((tag) => {
    const key = tag.toLowerCase();
    return key && !seen.has(key) && seen.add(key);
  });
}

function hashtags(text) {
  const runs = text.replace(/https?:\/\/\S+/g, " ").matchAll(/(?<![\p{L}\p{M}\p{N}_&/])(?:#[\p{L}\p{M}\p{N}_]+)+/gu);
  return [...runs].flatMap(([run]) => run.slice(1).split("#")).filter((tag) => /[^\p{N}_]/u.test(tag));
}

function meta(name) {
  return document.querySelector(`meta[property="og:${name}"]`)?.content?.trim();
}

function pageTags(id) {
  const url = URL.parse(meta("url") ?? "");
  if (!url || shortcode(url) !== id) return { rawTags: [], tagCandidates: [] };
  const caption = meta("title")?.split(/ on Instagram: /).slice(1).join(" ") ?? "";
  const author = url.pathname.match(/^\/([\w.]+)\/(?:p|reels?|tv)\//)?.[1];
  return { rawTags: uniqueTags(hashtags(caption)), tagCandidates: author ? [`User:${author}`] : [] };
}

// Instagram keeps the first post's metadata when it opens another one without a reload.
const loadedId = shortcode(location);

sh.watchSPA(async ({ url, signal }) => {
  const id = shortcode(url);
  if (!id || id !== loadedId) return null;

  const route = url.pathname.match(/\/(p|reels?|tv)\/[\w-]+\/?$/)[1];
  const details = await sh.waitFor(() => {
    const article = document.querySelector("main article");
    const video = article?.querySelector("video");
    const ogVideo = meta("video");
    const ogImage = sh.getOgImage();
    const photos = Array.from(article?.querySelectorAll('img[alt]:not([alt*="profile picture" i])') ?? [])
      .filter((image) => image.naturalWidth >= 240 && image.src)
      .map((image) => image.currentSrc || image.src);
    if (route !== "p" || video || ogVideo) {
      return { video: true, cover: video?.poster || ogImage || photos[0] };
    }
    if (photos.length || ogImage) return { photos: [...new Set(photos.length ? photos : [ogImage])] };
    return null;
  }, { timeout: 10000, signal });
  if (!details || signal.aborted) return null;

  const { photos } = details;
  return {
    identifier: `instagram_${id}`,
    title: meta("title") || `Instagram post ${id}`,
    url: `https://www.instagram.com/${route === "reels" ? "reel" : route}/${id}/`,
    ...(details.video && { cover: details.cover, downloadType: "yt-dlp" }),
    ...(photos?.length === 1 && { cover: photos[0], contentUrl: photos[0], downloadType: "direct" }),
    ...(photos?.length > 1 && { cover: photos[0], contentUrls: photos, downloadType: "direct-gallery" }),
    ...pageTags(id),
  };
}, { key: (_target, url) => shortcode(url) });
