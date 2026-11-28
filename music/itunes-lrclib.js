/// <reference path="../types/plugin-sdk.d.ts" />

function mapItunesItem(item) {
  const id = String(item.trackId || "");
  const cover = item.artworkUrl100
    ? String(item.artworkUrl100).replace("100x100bb", "600x600bb")
    : null;
  return {
    id,
    title: String(item.trackName || ""),
    artist: String(item.artistName || ""),
    album: item.collectionName ? String(item.collectionName) : null,
    durationMs: Number(item.trackTimeMillis || 0) || undefined,
    coverUrl: cover,
    playUrl: item.previewUrl ? String(item.previewUrl) : null,
    detailUrl: id ? `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}` : null,
  };
}

export default definePlugin({
  id: "itunes-lrclib",
  name: "iTunes Search + LRCLIB",
  version: "2.0.0",
  domain: "music",
  baseUrl: "https://itunes.apple.com",
  group: "国际曲库 / 歌词",
  description: "Apple iTunes 官方搜索（600px 封面 + 30s M4A 试听流）配合 LRCLIB 同步 LRC 歌词",
  checkKeyword: "Shake It Off",
  rateLimit: "10/1000",
  weight: 70,
  headers: {
    "User-Agent": "xmedia/0.1.0",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
  },
  qualities: ["256"],
  exploreCategories: [{ title: "流行热门", id: "taylor swift" }],
  search(ctx, { keyword, limit }) {
    const data = ctx.http
      .get("https://itunes.apple.com/search", {
        query: { term: keyword, media: "music", entity: "song", limit },
      })
      .json();
    const results = (data && data.results) || [];
    return results.map(mapItunesItem);
  },
  explore(ctx, { categoryId, limit }) {
    const term = String(categoryId || "taylor swift").trim() || "taylor swift";
    const data = ctx.http
      .get("https://itunes.apple.com/search", {
        query: { term, media: "music", entity: "song", limit },
      })
      .json();
    const results = (data && data.results) || [];
    return results.map(mapItunesItem);
  },
  getTrackInfo(ctx, { id, trackId }) {
    const target = String(trackId || id || "").trim();
    const data = ctx.http
      .get("https://itunes.apple.com/lookup", { query: { id: target } })
      .json();
    const first = data && data.results && data.results[0];
    if (!first) throw new Error("未找到曲目信息");
    return mapItunesItem(first);
  },
  getStream(ctx, { id, trackId, playUrl }) {
    if (playUrl) {
      return { url: playUrl, format: "m4a", bitrate: 256 };
    }
    const target = String(trackId || id || "").trim();
    const data = ctx.http
      .get("https://itunes.apple.com/lookup", { query: { id: target } })
      .json();
    const first = data && data.results && data.results[0];
    if (!first || !first.previewUrl) return null;
    return {
      url: String(first.previewUrl),
      format: "m4a",
      bitrate: 256,
    };
  },
  getLyrics(ctx, { track }) {
    const q = [track && track.title, track && track.artist].filter(Boolean).join(" ").trim();
    if (!q) return null;
    const list = ctx.http.get("https://lrclib.net/api/search", { query: { q } }).json();
    if (!Array.isArray(list) || list.length === 0) return null;
    const synced = list.find((item) => item && item.syncedLyrics);
    const lrc = (synced && synced.syncedLyrics) || (list[0] && list[0].plainLyrics) || "";
    return lrc ? { lyric: String(lrc) } : null;
  },
});
