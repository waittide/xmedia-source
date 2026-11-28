/// <reference path="../types/plugin-sdk.d.ts" />

const API_BASE = "https://api.audius.co/v1";

function mapTrack(t) {
  const id = String(t.id || "");
  const artwork = t.artwork || {};
  const coverUrl = artwork["480x480"] || artwork["150x150"] || artwork["1000x1000"] || null;
  return {
    id,
    title: String(t.title || ""),
    artist: t.user && t.user.name ? String(t.user.name) : "",
    album: t.genre ? String(t.genre) : null,
    durationSecs: Number(t.duration || 0) || undefined,
    coverUrl,
    urlId: id,
    playUrl: `${API_BASE}/tracks/${encodeURIComponent(id)}/stream?app_name=xmedia`,
    detailUrl: `${API_BASE}/tracks/${encodeURIComponent(id)}?app_name=xmedia`,
  };
}

export default definePlugin({
  id: "audius",
  name: "Audius Public API",
  version: "2.0.0",
  domain: "music",
  baseUrl: "https://api.audius.co",
  group: "独立 / 电子",
  description: "Audius 去中心化公开音乐 REST API，免密钥支持热门榜、搜索、高清封面与完整 MP3 音频流",
  checkKeyword: "fragments",
  rateLimit: "10/1000",
  weight: 90,
  headers: {
    "User-Agent": "xmedia/0.1.0",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
  },
  qualities: ["320"],
  exploreCategories: [
    { title: "热门趋势", id: "trending" },
    { title: "电子舞曲", id: "Electronic" },
  ],
  search(ctx, { keyword, limit }) {
    const resp = ctx.http.get(`${API_BASE}/tracks/search`, {
      query: { query: keyword, app_name: "xmedia", limit },
    });
    const list = (resp.json() && resp.json().data) || [];
    return Array.isArray(list) ? list.map(mapTrack) : [];
  },
  explore(ctx, { categoryId, limit }) {
    const query = { app_name: "xmedia", limit };
    if (categoryId && categoryId !== "trending") {
      query.genre = categoryId;
    }
    const resp = ctx.http.get(`${API_BASE}/tracks/trending`, { query });
    const list = (resp.json() && resp.json().data) || [];
    return Array.isArray(list) ? list.map(mapTrack) : [];
  },
  getTrackInfo(ctx, { id, trackId }) {
    const target = String(trackId || id || "").trim();
    const resp = ctx.http.get(`${API_BASE}/tracks/${encodeURIComponent(target)}`, {
      query: { app_name: "xmedia" },
    });
    const data = resp.json() && resp.json().data;
    if (!data) throw new Error("未找到曲目详情");
    return mapTrack(data);
  },
  getStream(_ctx, { id, urlId, playUrl }) {
    const target = String(urlId || id || "").trim();
    const url = playUrl || `${API_BASE}/tracks/${encodeURIComponent(target)}/stream?app_name=xmedia`;
    return {
      url,
      format: "mp3",
      bitrate: 320,
    };
  },
});
