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
  version: "2.1.0",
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
  getComments(ctx, { targetId, trackId, detailUrl, page, sort }) {
    let id = String(trackId || targetId || "").trim();
    if (!id && detailUrl) {
      const m = /\/tracks\/([^/?#]+)/i.exec(String(detailUrl));
      if (m) id = decodeURIComponent(m[1]);
    }
    if (!id) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    const limit = 20;
    const offset = (pn - 1) * limit;
    const data = ctx.http
      .get(`${API_BASE}/tracks/${encodeURIComponent(id)}/comments`, {
        query: {
          limit,
          offset,
          sort_method: sort === "latest" ? "newest" : "top",
          app_name: "xmedia",
        },
      })
      .json();
    const list = Array.isArray(data && data.data) ? data.data : [];
    const relatedUsers = new Map();
    const users = (data && data.related && Array.isArray(data.related.users)) ? data.related.users : [];
    for (const u of users) {
      if (u && u.id) relatedUsers.set(String(u.id), u);
    }
    const mapComment = (c) => {
      const u = (c && c.user) || relatedUsers.get(String((c && c.user_id) || "")) || {};
      const pic = u.profile_picture || {};
      return {
        id: String((c && c.id) || ""),
        author: String(u.name || u.handle || "Audius User"),
        avatarUrl: pic["150x150"] || pic["480x480"] || undefined,
        content: String((c && c.message) || "").trim(),
        createdAt: c && c.created_at ? String(c.created_at) : undefined,
        likes: Number((c && c.react_count) || 0) || 0,
        replyCount: Number((c && c.reply_count) || 0) || 0,
        replies: Array.isArray(c && c.replies) ? c.replies.map(mapComment).filter((x) => x.content) : [],
      };
    };
    const items = list.map(mapComment).filter((x) => x.content);
    return {
      items,
      hasMore: list.length >= limit,
    };
  },
});
