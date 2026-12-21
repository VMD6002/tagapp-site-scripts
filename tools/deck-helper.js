const deckHelper = (() => {
  const rawBaseUrl = "$DECK";
  const baseUrl = rawBaseUrl.startsWith("$") ? "" : rawBaseUrl.trim().replace(/\/+$/, "");
  const rawLibraryId = "$DECK_LIB";
  const libraryId = rawLibraryId.startsWith("$") ? "" : rawLibraryId.trim();
  let tabId;

  async function resolve({ scope, item, genres, signal }) {
    try {
      if (!baseUrl || !libraryId) return null;
      const timeout = AbortSignal.timeout(3000);
      const response = await fetch(baseUrl + "/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ server: libraryId, scope, item, genres }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) return null;
      const { serverId, defaultTags, groups, alreadySaved, savedTags, savedGroups } = await response.json();
      return { serverId, defaultTags, groups, alreadySaved, savedTags, savedGroups };
    } catch {
      return null;
    }
  }

  function connectLive({ scope, item, genres, onPush, signal }) {
    if (!baseUrl || !libraryId || typeof window === "undefined" || typeof document === "undefined"
      || typeof WebSocket === "undefined" || signal?.aborted) return;

    let wsUrl;
    try {
      wsUrl = new URL(baseUrl + "/ws");
      if (wsUrl.protocol === "https:") wsUrl.protocol = "wss:";
      else if (wsUrl.protocol === "http:") wsUrl.protocol = "ws:";
      else return;
      tabId ??= globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
    } catch {
      return;
    }

    let socket;
    let timer;
    let stopped = false;
    let delay = 500;
    const send = (type) => {
      try {
        if (socket?.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({
          type, serverId: libraryId, tabId, scope, item, genres,
          visible: document.visibilityState === "visible",
        }));
      } catch {}
    };
    const updateVisibility = () => send("tab:state");
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("pagehide", stop);
      signal?.removeEventListener("abort", stop);
      try { socket?.close(); } catch {}
    };
    const retry = () => {
      if (stopped) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
    function connect() {
      if (stopped) return;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        retry();
        return;
      }
      socket.onopen = () => {
        if (stopped) return;
        delay = 500;
        send("tab:hello");
      };
      socket.onclose = retry;
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        try {
          const push = JSON.parse(data);
          if (push.type === "deck:push" && push.serverId === libraryId && push.itemId === item.id) {
            onPush({ defaultTags: push.defaultTags, groups: push.groups });
          }
        } catch {}
      };
    }

    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("pagehide", stop);
    signal?.addEventListener("abort", stop, { once: true });
    connect();
    return stop;
  }

  async function enrich(details, { scope, genres = [], tagCandidates, signal, onPush }) {
    const { identifier: id, title, url, cover, defaultTags: baseTags } = details;
    const context = { scope, item: { id, title, url, cover, baseTags, tagCandidates }, genres, signal };
    const apply = (result) => {
      if (Array.isArray(result?.defaultTags)) details.defaultTags = result.defaultTags;
      if (Array.isArray(result?.groups)) details.groups = result.groups;
    };
    const resolved = await resolve(context);
    if (signal?.aborted) return details;
    apply(resolved);
    if (onPush) {
      connectLive({ ...context, onPush(push) {
        apply(push);
        onPush({ ...details });
      } });
    }
    return details;
  }

  return { resolve, connectLive, enrich };
})();
