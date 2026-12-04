const post = location.pathname.match(/^\/(p|reels?|tv)\/([\w-]+)\/?$/);
if (!post) return;

const [, route, shortcode] = post;
const details = await sh.waitFor(() => {
  const article = document.querySelector("main article");
  const video = article?.querySelector("video");
  const ogVideo = document.querySelector('meta[property="og:video"]')?.content;
  const ogImage = sh.getOgImage();
  const photos = Array.from(article?.querySelectorAll('img[alt]:not([alt*="profile picture" i])') ?? [])
    .filter((image) => image.naturalWidth >= 240 && image.src)
    .map((image) => image.currentSrc || image.src);
  if (route !== "p" || video || ogVideo) {
    return { video: true, cover: video?.poster || ogImage || photos[0] };
  }
  if (photos.length || ogImage) return { photos: [...new Set(photos.length ? photos : [ogImage])] };
  return null;
}, { timeout: 10000 });
if (!details) return;

const title = document.querySelector('meta[property="og:title"]')?.content?.trim();
ctdls.identifier = `instagram_${shortcode}`;
ctdls.title = title || `Instagram post ${shortcode}`;
ctdls.url = `https://www.instagram.com/${route === "reels" ? "reel" : route}/${shortcode}/`;
if (details.video) {
  ctdls.cover = details.cover;
  ctdls.downloadType = "yt-dlp";
} else if (details.photos.length === 1) {
  ctdls.cover = ctdls.contentUrl = details.photos[0];
  ctdls.downloadType = "direct";
} else {
  ctdls.cover = details.photos[0];
  ctdls.contentUrls = details.photos;
  ctdls.downloadType = "direct-gallery";
}
