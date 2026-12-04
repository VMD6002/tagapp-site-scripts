function videoId(url) {
  const id = url.pathname === "/watch"
    ? url.searchParams.get("v")
    : url.pathname.match(/^\/shorts\/([^/]+)\/?$/)?.[1];
  return /^[\w-]{11}$/.test(id ?? "") ? id : null;
}

sh.watchSPA(async ({ url, signal }) => {
  const id = videoId(url);
  if (!id) return null;
  sh.setDetails(null);

  const video = await sh.waitFor(() => {
    const player = document.querySelector(
      url.pathname === "/watch" ? "#movie_player" : "ytd-reel-video-renderer[is-active] .html5-video-player, ytm-reel-video-renderer[is-active] .html5-video-player, #shorts-player, #movie_player",
    );
    const responses = [player?.getPlayerResponse?.(), window.ytInitialPlayerResponse];
    const details = responses.map((response) => response?.videoDetails)
      .find((candidate) => candidate?.videoId === id);
    if (details?.title) return details;

    const data = player?.getVideoData?.();
    if (data?.video_id === id && data.title) return data;
    return null;
  }, { timeout: 10000, signal });

  if (!video || signal.aborted) return null;
  return {
    identifier: `youtube_${id}`,
    title: video.title,
    url: `https://www.youtube.com/watch?v=${id}`,
    cover: video.thumbnail?.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    downloadType: "yt-dlp",
  };
}, { key: (_target, url) => videoId(url) });
