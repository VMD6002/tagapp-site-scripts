const ITEM_SELECTOR = 'article:not(article article):not([role="dialog"] article)';
const STATUS_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/;
const BARE_STATUS_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/?$/;
const PHOTO_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/photo\/(\d+)\/?$/;
const MEDIA_PATH_RE = /^\/(i\/web|[^/]+)\/status\/(\d+)\/(?:photo|video)\/\d+\/?$/;
const GIF_MP4_RE = /^https:\/\/video\.twimg\.com\/tweet_video\/[^?#]+\.mp4(?:[?#]|$)/i;
const STATUS_WAIT_MS = 8000;
const MEDIA_HYDRATE_MS = 5000;
const RETRY_MS = 350;

function statusRoute(url) {
  return url.pathname.match(STATUS_PATH_RE);
}

function belongsToPost(element, article) {
  if (element.closest("article") !== article) return false;
  const card = element.closest('[role="link"], [data-slot="embedded-tweet-frame"], [data-testid="card.wrapper"]');
  return !card || !article.contains(card);
}

function inPostText(element, article) {
  const text = element.closest("[lang]");
  return Boolean(text && article.contains(text));
}

function postInfo(article, expectedId) {
  let bareFallback = null;
  let mediaFallback = null;
  for (const link of article.querySelectorAll('a[href*="/status/"]')) {
    if (!belongsToPost(link, article) || inPostText(link, article)) continue;
    const bare = link.pathname.match(BARE_STATUS_RE);
    if (bare) {
      if (expectedId) {
        if (bare[2] === expectedId) {
          return { author: bare[1], id: bare[2], pathname: `/${bare[1]}/status/${bare[2]}` };
        }
        continue;
      }
      if (link.getAttribute("aria-current") === "page") {
        return { author: bare[1], id: bare[2], pathname: `/${bare[1]}/status/${bare[2]}` };
      }
      bareFallback ??= { author: bare[1], id: bare[2], pathname: `/${bare[1]}/status/${bare[2]}` };
      continue;
    }
    const media = link.pathname.match(MEDIA_PATH_RE);
    if (media && (!expectedId || media[2] === expectedId)) {
      mediaFallback ??= { author: media[1], id: media[2], pathname: `/${media[1]}/status/${media[2]}` };
    }
  }
  return bareFallback || mediaFallback;
}

function findStatusArticle(id) {
  for (const article of document.querySelectorAll(ITEM_SELECTOR)) {
    if (postInfo(article, id)) return article;
  }
  return null;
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

const mediaSeenAt = new WeakMap();
let waitingStatusId = null;
let waitingStatusSince = 0;

function extractArticle(article, info, trigger) {
  const photosByIndex = new Map();
  for (const link of article.querySelectorAll('a[href*="/photo/"]')) {
    if (!belongsToPost(link, article)) continue;
    const match = link.pathname.match(PHOTO_PATH_RE);
    if (!match || match[2] !== info.id) continue;
    const index = Number(match[3]);
    const img = link.querySelector('img[src^="https://pbs.twimg.com/media/"]');
    if (!photosByIndex.has(index) || img) photosByIndex.set(index, img);
  }
  const photoEntries = [...photosByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, img]) => img);

  const videos = Array.from(article.querySelectorAll("video"))
    .filter((video) => belongsToPost(video, article));
  const videoThumb = Array.from(article.querySelectorAll('img[alt="Video thumbnail"][src^="https://pbs.twimg.com/"]'))
    .find((img) => belongsToPost(img, article) && !img.closest('a[href*="/photo/"]'));

  const noMediaYet = !photoEntries.length && !videos.length && !videoThumb;
  const unloadedPhotos = photoEntries.some((img) => !img);
  const unloadedVideo = videos.length > 0 && !videos.some((v) => v.poster) && !videoThumb;
  if (noMediaYet || unloadedPhotos || unloadedVideo) {
    const firstSeen = mediaSeenAt.get(article) ?? Date.now();
    mediaSeenAt.set(article, firstSeen);
    if (Date.now() - firstSeen < MEDIA_HYDRATE_MS) {
      trigger(RETRY_MS);
      return "pending";
    }
  }

  const loadedImgs = photoEntries.filter(Boolean);
  const photos = [...new Set(loadedImgs.map((img) => photoUrl(img.src, "orig")))];
  const directGifs = videos
    .map((v) => v.currentSrc || v.src || "")
    .filter((src) => GIF_MP4_RE.test(src));
  const hasStreamVideo = videos.length > directGifs.length || Boolean(videoThumb && !videos.length);

  if (!photos.length && !videos.length && !videoThumb) return null;

  const details = {
    identifier: `x_${sh.toBase36(info.id)}`,
    url: `https://x.com${info.pathname}`,
  };
  const text = Array.from(article.querySelectorAll("[lang]"))
    .find((element) => belongsToPost(element, article));
  details.title = text?.textContent.trim()
    || (/^i(?:\/web)?$/.test(info.author) ? `X post ${info.id}` : `Post by @${info.author}`);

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
    const info = postInfo(target, id);
    return info ? extractArticle(target, info, trigger) : null;
  }

  waitingStatusId = null;
  if (!target) return null;
  const info = postInfo(target);
  return info ? extractArticle(target, info, trigger) : null;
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
    return article ? postInfo(article)?.id ?? null : null;
  },
});
