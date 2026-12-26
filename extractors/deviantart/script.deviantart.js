function deviationId(url) {
  return url.pathname.match(/^\/[^/]+\/art\/[^/]+-(\d+)\/?$/)?.[1] ?? null;
}

function uniqueTags(tags) {
  const seen = new Set();
  return tags.filter((tag) => {
    const key = tag.toLowerCase();
    return key && !seen.has(key) && seen.add(key);
  });
}

function mediaUrl(value) {
  if (!value) return null;
  const url = URL.parse(value, location.href);
  return url?.protocol === "https:" && /(?:^|\.)(?:wixmp\.com|deviantart\.net)$/.test(url.hostname)
    ? url : null;
}

function asset(url) {
  return url.origin + url.pathname.split("/v1/")[0];
}

function srcsetUrls(element) {
  // A URL token may contain commas. A trailing comma ends a candidate without a descriptor.
  let remaining = element?.getAttribute("srcset") ?? "";
  const urls = [];
  while (remaining) {
    const match = remaining.match(/^[\s,]*([^\s,]\S*)/);
    if (!match) break;
    const url = match[1];
    urls.push(url.replace(/,+$/, ""));
    remaining = remaining.slice(match[0].length);
    if (!url.endsWith(",")) remaining = remaining.replace(/^[^,]*,?/, "");
  }
  return urls;
}

function probeImage(url, signal) {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    function finish(result) {
      signal.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      image.removeAttribute("src");
      resolve(result);
    }
    function abort() {
      finish(null);
    }
    image.onload = () => finish(image.naturalWidth && image.naturalHeight
      ? { url, width: image.naturalWidth, height: image.naturalHeight } : null);
    image.onerror = abort;
    signal.addEventListener("abort", abort, { once: true });
    image.src = url.href;
  });
}

function hasExplicitExpiry(url) {
  // WixMP transform and download tokens can have different lifetimes.
  const token = url.searchParams.get("token")?.split(".");
  if (!token || token.length !== 3 || !token[2]) return false;
  try {
    const { exp } = JSON.parse(atob(token[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Number.isFinite(exp) && exp > 0;
  } catch {
    return false;
  }
}

sh.watchSPA(async ({ url, signal }) => {
  const id = deviationId(url);
  if (!id) return null;
  sh.setDetails(null);

  const artwork = await sh.waitFor(() => {
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    const ogUrl = document.querySelector('meta[property="og:url"]')?.content;
    const metadataUrls = [canonical, ogUrl].filter(Boolean);
    if (!metadataUrls.length || metadataUrls.some((href) => {
      const parsed = URL.parse(href, url);
      return !parsed || parsed.hostname !== url.hostname || deviationId(parsed) !== id;
    })) return null;
    const title = document.querySelector("main h1, [role=main] h1, h1")?.textContent.trim();
    const preview = mediaUrl(sh.getOgImage());
    if (!title || !preview) return null;

    const images = [...document.querySelectorAll("main img, [role=main] img")];
    const primary = images.filter((image) => {
      const src = mediaUrl(image.currentSrc || image.src);
      return !image.closest('[data-testid="thumb"]') && image.naturalWidth > 0 && image.getClientRects().length > 0
        && src && asset(src) === asset(preview);
    }).sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0];
    if (!primary) return null;
    return { title, primary, preview };
  }, { timeout: 10000, signal });
  if (!artwork || signal.aborted) return null;

  const { title, primary, preview } = artwork;
  const current = mediaUrl(primary.currentSrc || primary.src);
  const primaryImage = { url: current, width: primary.naturalWidth, height: primary.naturalHeight };
  const sources = [...(primary.closest("picture")?.querySelectorAll("source[srcset]") ?? [])];
  const responsiveUrls = [primary, ...sources].flatMap(srcsetUrls);
  // A responsive image's natural size can be density-corrected. A detached image has no srcset.
  const candidates = new Map();
  for (const value of [...(responsiveUrls.length ? [current.href] : []), primary.src, preview.href, ...responsiveUrls]) {
    const candidate = mediaUrl(value);
    if (candidate && asset(candidate) === asset(current)) candidates.set(candidate.href, candidate);
  }
  if (!responsiveUrls.length) candidates.delete(current.href);
  const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
  const images = (await Promise.all(Array.from(candidates.values(),
    (candidate) => probeImage(candidate, probeSignal)))).filter(Boolean);
  if (signal.aborted) return null;

  if (!images.some(({ url }) => url.href === current.href)) images.push(primaryImage);
  images.sort((a, b) => b.width * b.height - a.width * a.height);
  const content = images[0].url;
  const cover = (images.find(({ width, height }) => Math.max(width, height) <= 640) ?? images.at(-1)).url;
  const defaultTags = ["Site:DeviantArt"];
  if (hasExplicitExpiry(content)) defaultTags.push("local:expiring-content-url");
  if (hasExplicitExpiry(cover)) defaultTags.push("local:expiring-cover-url");

  const tagList = document.querySelector("main a[data-tagname], [role=main] a[data-tagname]")?.parentElement;
  const tags = [...(tagList?.querySelectorAll("a[data-tagname]") ?? [])];

  return {
    identifier: `deviantart_${id}`,
    title,
    url: new URL(url.pathname, url.origin).href,
    cover: cover.href,
    contentUrl: content.href,
    downloadType: "direct",
    defaultTags,
    rawTags: uniqueTags(tags.map((tag) => tag.getAttribute("data-tagname"))),
    tagCandidates: [`Artist:${url.pathname.split("/")[1]}`],
  };
}, { key: (_target, url) => deviationId(url) });
