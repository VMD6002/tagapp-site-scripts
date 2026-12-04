const status = location.pathname.match(/^\/(i\/web|[^/]+)\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/);
if (!status) return;

const [, author, id] = status;
function belongsToPost(element, article) {
  if (element.closest("article") !== article) return false;
  const card = element.closest('[role="link"], [data-testid="card.wrapper"]');
  return !card || !article.contains(card);
}

const post = await sh.waitFor(() => {
  for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
    const permalink = Array.from(article.querySelectorAll("a[href]")).find((link) =>
      link.querySelector("time") && link.pathname.endsWith(`/status/${id}`),
    );
    if (!permalink) continue;

    const mediaLinks = Array.from(article.querySelectorAll('a[href*="/photo/"]'))
      .filter((link) => link.pathname.startsWith(`${permalink.pathname}/photo/`));
    const photos = mediaLinks.map((link) => link.querySelector('img[src^="https://pbs.twimg.com/media/"]'));
    const video = Array.from(article.querySelectorAll('[data-testid="videoPlayer"], [data-testid="videoComponent"]'))
      .find((element) => belongsToPost(element, article));
    if (video || (photos.length && photos.every(Boolean))) {
      return { article, video, photos: photos.filter(Boolean), pathname: permalink.pathname };
    }
  }
  return null;
}, { timeout: 8000 });
if (!post) return;

const photos = [...new Set(post.photos.map((img) => {
  const url = new URL(img.src);
  url.searchParams.set("name", "orig");
  return url.href;
}))];

ctdls.identifier = `x_${id}`;
ctdls.url = `https://x.com${post.pathname}`;
const text = Array.from(post.article.querySelectorAll('[data-testid="tweetText"]'))
  .find((element) => belongsToPost(element, post.article));
ctdls.title = text?.textContent.trim()
  || (/^i(?:\/web)?$/.test(author) ? `X post ${id}` : `Post by @${author}`);
ctdls.cover = post.video?.querySelector("video[poster]")?.poster || post.photos[0]?.src || sh.getOgImage();
if (post.video) {
  ctdls.downloadType = "yt-dlp";
} else if (photos.length === 1) {
  ctdls.downloadType = "direct";
  ctdls.contentUrl = photos[0];
} else {
  ctdls.downloadType = "direct-gallery";
  ctdls.contentUrls = photos;
}
