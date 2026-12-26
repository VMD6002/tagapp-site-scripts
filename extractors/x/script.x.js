const ITEM_SELECTOR = 'article:not(article article):not([role="dialog"] article)';
const EMBEDDED_SELECTOR = '[role="link"], [data-slot="embedded-tweet-frame"], [data-testid="card.wrapper"]';
const STATUS_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/;
const BARE_STATUS_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/?$/;
const PHOTO_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/photo\/(\d+)\/?$/;
const MEDIA_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/(?:photo|video)\/\d+\/?$/;
const GIF_MP4_RE = /^https:\/\/video\.twimg\.com\/tweet_video\/[^?#]+\.mp4(?:[?#]|$)/i;
const VIDEO_THUMB_RE = /^https:\/\/pbs\.twimg\.com\/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)\//;
const { titleWordLimit, titleCharacterLimit } = sh.options;
const STATUS_WAIT_MS = 8000;
const MEDIA_HYDRATE_MS = 5000;
const RETRY_MS = 350;

function statusRoute(url) {
  return url.pathname.match(STATUS_PATH_RE);
}

function unwrapRepost(article) {
  if (!article) return null;
  const inner = Array.from(article.querySelectorAll("article")).find((child) => {
    if (child.parentElement?.closest("article") !== article) return false;
    const card = child.closest(EMBEDDED_SELECTOR);
    return !card || !article.contains(card);
  });
  return inner || article;
}

function belongsToPost(element, article) {
  if (element.closest("article") !== article) return false;
  const card = element.closest(EMBEDDED_SELECTOR);
  return !card || !article.contains(card);
}

function inPostText(element, article) {
  const text = element.closest("[lang]");
  return Boolean(text && article.contains(text));
}

function statusInfoFromPath(pathname, expectedId) {
  const bare = pathname?.match(BARE_STATUS_RE);
  if (!bare || (expectedId && bare[2] !== expectedId)) return null;
  return { author: bare[1], id: bare[2], pathname: `/${bare[1]}/status/${bare[2]}` };
}

function postInfo(article, expectedId) {
  let bareFallback = null;
  let mediaFallback = null;
  for (const link of article.querySelectorAll('a[href*="/status/"]')) {
    if (!belongsToPost(link, article) || inPostText(link, article)) continue;
    const bare = statusInfoFromPath(link.pathname, expectedId);
    if (bare) {
      if (expectedId || link.getAttribute("aria-current") === "page") return bare;
      bareFallback ??= bare;
      continue;
    }
    const media = link.pathname.match(MEDIA_PATH_RE);
    if (media && (!expectedId || media[2] === expectedId)) {
      mediaFallback ??= { author: media[1], id: media[2], pathname: `/${media[1]}/status/${media[2]}` };
    }
  }
  if (bareFallback || mediaFallback) return bareFallback || mediaFallback;
  const frame = article.closest('[data-slot="embedded-tweet-frame"]');
  if (frame) {
    const fromData = statusInfoFromPath(frame.getAttribute("data-href"), expectedId);
    if (fromData) return fromData;
    for (const link of frame.querySelectorAll('a[href*="/status/"]')) {
      if (inPostText(link, article)) continue;
      const bare = statusInfoFromPath(link.pathname, expectedId);
      if (bare) return bare;
    }
  }
  return null;
}

function quotedPost(article) {
  const frame = Array.from(article.querySelectorAll('[data-slot="embedded-tweet-frame"]'))
    .find((el) => el.closest("article") === article);
  const quotedArticle = frame?.querySelector("article");
  if (!quotedArticle) return null;
  const info = postInfo(quotedArticle);
  return info ? { article: quotedArticle, info } : null;
}

function findStatusArticle(id) {
  let quotedFallback = null;
  for (const article of document.querySelectorAll(ITEM_SELECTOR)) {
    const post = unwrapRepost(article);
    if (postInfo(post, id)) return article;
    if (!quotedFallback) {
      const quoted = quotedPost(post);
      if (quoted?.info.id === id) quotedFallback = quoted.article;
    }
  }
  return quotedFallback;
}

function photoUrl(src, size) {
  if (!src?.startsWith("https://pbs.twimg.com/")) return src;
  const url = new URL(src);
  const format = url.searchParams.get("format");
  if (/\/[\w-]+$/.test(url.pathname) && /^(?:jpe?g|png|gif|webp|avif)$/i.test(format ?? "")) {
    url.pathname += `.${format.toLowerCase()}`;
    url.searchParams.delete("format");
  }
  if (size) url.searchParams.set("name", size);
  return url.href;
}

function postText(article) {
  const byLang = Array.from(article.querySelectorAll("[lang]"))
    .find((el) => belongsToPost(el, article));
  if (byLang) return byLang.textContent.trim();
  const byDir = Array.from(article.querySelectorAll('[dir="auto"].whitespace-pre-wrap'))
    .find((el) => belongsToPost(el, article) && !el.closest("a"));
  return byDir?.textContent.trim() || "";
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

function splitComment(rawText) {
  const text = rawText.replace(/\r\n?/g, "\n").trim();
  if (!text) return { title: "", rest: "" };

  const nl = text.indexOf("\n");
  const firstLine = (nl === -1 ? text : text.slice(0, nl)).trimEnd();
  const afterFirstLine = nl === -1 ? "" : text.slice(nl + 1).trim();

  const words = Array.from(firstLine.matchAll(/\S+/g));
  if (words.length <= titleWordLimit && Array.from(firstLine).length <= titleCharacterLimit) {
    return { title: firstLine, rest: afterFirstLine };
  }

  let splitAt = 0;
  for (let i = 0; i < words.length && i < titleWordLimit; i++) {
    const end = words[i].index + words[i][0].length;
    if (i > 0 && Array.from(firstLine.slice(0, end)).length > titleCharacterLimit) break;
    splitAt = end;
  }

  if (!splitAt || Array.from(firstLine.slice(0, splitAt)).length > titleCharacterLimit) {
    const chars = Array.from(firstLine);
    const head = chars.slice(0, titleCharacterLimit).join("").trimEnd();
    const tail = chars.slice(titleCharacterLimit).join("").trimStart();
    const rest = [tail, afterFirstLine].filter(Boolean).join("\n\n");
    return { title: `${head}...`, rest };
  }

  return {
    title: `${firstLine.slice(0, splitAt).trimEnd()}...`,
    rest: text.slice(splitAt).trim(),
  };
}

function collectMedia(article, statusId, { allowBarePhotos = false } = {}) {
  const photosByIndex = new Map();
  for (const link of article.querySelectorAll('a[href*="/photo/"]')) {
    if (!belongsToPost(link, article)) continue;
    const match = link.pathname.match(PHOTO_PATH_RE);
    if (!match || match[2] !== statusId) continue;
    const index = Number(match[3]);
    const img = link.querySelector('img[src^="https://pbs.twimg.com/media/"]');
    if (!photosByIndex.has(index) || img) photosByIndex.set(index, img);
  }
  let photoEntries = [...photosByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, img]) => img);

  if (!photoEntries.length && allowBarePhotos) {
    photoEntries = Array.from(article.querySelectorAll('img[src^="https://pbs.twimg.com/media/"]'))
      .filter((img) => belongsToPost(img, article) && img.alt !== "Card image");
  }

  const videos = Array.from(article.querySelectorAll("video"))
    .filter((video) => belongsToPost(video, article));
  const videoThumb = Array.from(article.querySelectorAll('img[src^="https://pbs.twimg.com/"]'))
    .find((img) =>
      belongsToPost(img, article)
      && !img.closest('a[href*="/photo/"]')
      && (img.alt === "Video thumbnail" || VIDEO_THUMB_RE.test(img.src)),
    );

  const loadedImgs = photoEntries.filter(Boolean);
  const photos = [...new Set(loadedImgs.map((img) => photoUrl(img.src, "orig")))];
  const directGifs = videos
    .map((v) => v.currentSrc || v.src || "")
    .filter((src) => GIF_MP4_RE.test(src));
  const hasMedia = Boolean(photoEntries.length || videos.length || videoThumb);
  const unloaded = photoEntries.some((img) => !img)
    || (videos.length > 0 && !videos.some((v) => v.poster) && !videoThumb);

  return { videos, videoThumb, loadedImgs, photos, directGifs, hasMedia, unloaded };
}

const mediaSeenAt = new WeakMap();
let waitingStatusId = null;
let waitingStatusSince = 0;

function extractArticle(article, info, trigger) {
  const ownMedia = collectMedia(article, info.id);
  const quoted = ownMedia.hasMedia ? null : quotedPost(article);
  const quotedMedia = quoted ? collectMedia(quoted.article, quoted.info.id, { allowBarePhotos: true }) : null;
  const usingQuoted = Boolean(!ownMedia.hasMedia && quotedMedia?.hasMedia);
  const media = usingQuoted ? quotedMedia : ownMedia;

  if (!media.hasMedia || media.unloaded) {
    const firstSeen = mediaSeenAt.get(article) ?? Date.now();
    mediaSeenAt.set(article, firstSeen);
    if (Date.now() - firstSeen < MEDIA_HYDRATE_MS) {
      trigger(RETRY_MS);
      return "pending";
    }
  }

  const { videos, videoThumb, loadedImgs, photos, directGifs } = media;
  const hasStreamVideo = videos.length > directGifs.length || Boolean(videoThumb && !videos.length);

  if (!photos.length && !videos.length && !videoThumb) return null;

  const details = {
    identifier: `x_${sh.toBase36(info.id)}`,
    url: `https://x.com${info.pathname}`,
  };

  const ownText = postText(article);
  const quotedText = usingQuoted ? postText(quoted.article) : "";
  const { title, rest } = splitComment(ownText || quotedText);
  details.title = title
    || (/^i(?:\/web)?$/.test(info.author) ? `X post ${info.id}` : `Post by @${info.author}`);

  details.rawTags = uniqueTags(hashtags(`${ownText}\n${quotedText}`));
  details.tagCandidates = /^i(?:\/web)?$/.test(info.author) ? [] : [`User:${info.author}`];

  const extraParts = [];
  if (rest) extraParts.push(rest);
  if (usingQuoted) {
    extraParts.push(`Quoted: https://x.com${quoted.info.pathname}`);
    if (ownText && quotedText) extraParts.push(quotedText);
  }
  if (extraParts.length) {
    details.extraData = `\n${extraParts.join("\n\n")}`;
  }

  const poster = videos.find((v) => v.poster)?.poster || videoThumb?.src;
  if (hasStreamVideo) {
    details.cover = photoUrl(poster || loadedImgs[0]?.src);
    details.downloadType = "yt-dlp";
  } else if (photos.length && directGifs.length) {
    details.cover = photoUrl(loadedImgs[0]?.src || poster);
    details.downloadType = "direct-gallery";
    details.contentUrls = [...new Set([...photos, ...directGifs])];
  } else if (directGifs.length > 1) {
    details.cover = photoUrl(poster);
    details.downloadType = "direct-gallery";
    details.contentUrls = [...new Set(directGifs)];
  } else if (videos.length) {
    details.cover = photoUrl(poster);
    details.downloadType = "yt-dlp";
  } else if (photos.length === 1) {
    details.cover = photoUrl(loadedImgs[0].src);
    details.downloadType = "direct";
    details.contentUrl = photos[0];
  } else {
    details.cover = photoUrl(loadedImgs[0].src);
    details.downloadType = "direct-gallery";
    details.contentUrls = photos;
  }
  return details;
}

sh.watchSPA(({ url, target, trigger }) => {
  const status = statusRoute(url);
  if (status) {
    const id = status[2];
    if (!target) {
      if (waitingStatusId !== id) {
        waitingStatusId = id;
        waitingStatusSince = Date.now();
      }
      if (Date.now() - waitingStatusSince < STATUS_WAIT_MS) {
        trigger(RETRY_MS);
        return "pending";
      }
      return null;
    }
    waitingStatusId = null;
    const post = unwrapRepost(target);
    const info = postInfo(post, id);
    return info ? extractArticle(post, info, trigger) : null;
  }

  waitingStatusId = null;
  if (!target) return null;
  const post = unwrapRepost(target);
  const info = postInfo(post);
  return info ? extractArticle(post, info, trigger) : null;
}, {
  itemSelector: ITEM_SELECTOR,
  pick: ({ url, locked }) => {
    const status = statusRoute(url);
    if (status) return findStatusArticle(status[2]);
    const card = locked();
    if (!card) return null;
    const rect = card.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? card : null;
  },
  key: (article, url) => {
    const status = statusRoute(url);
    if (status) return article ? status[2] : null;
    const post = unwrapRepost(article);
    return post ? postInfo(post)?.id ?? null : null;
  },
});
