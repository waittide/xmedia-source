/// <reference path="../types/plugin-sdk.d.ts" />

const API_BASE = "https://music-api.gdstudio.xyz/api.php";

function mapTrack(item) {
  const id = String(item.id || "");
  return {
    id,
    title: String(item.name || ""),
    artists: Array.isArray(item.artist) ? item.artist : item.artist ? [String(item.artist)] : [],
    album: item.album ? String(item.album) : null,
    coverId: item.pic_id ? String(item.pic_id) : undefined,
    urlId: item.url_id ? String(item.url_id) : id,
    lyricId: item.lyric_id ? String(item.lyric_id) : id,
  };
}

export default definePlugin({
  id: "gdstudio-netease",
  name: "GDStudio Music API (网易云)",
  version: "2.0.0",
  domain: "music",
  baseUrl: "https://music-api.gdstudio.xyz",
  group: "综合音乐",
  description: "GDStudio 公开聚合音乐接口 (netease 通道)，支持搜索、最高 320k/FLAC 流地址、500px 封面与双语 LRC 歌词",
  checkKeyword: "Mojito",
  rateLimit: "5/1000",
  weight: 100,
  headers: {
    "User-Agent": "xmedia/0.1.0",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
    Referer: "https://music.163.com/",
  },
  qualities: ["128", "192", "320", "740", "999"],
  exploreCategories: [
    { title: "热歌榜", id: "热歌" },
    { title: "华语经典", id: "周杰伦" },
  ],
  search(ctx, { keyword, page, limit }) {
    const resp = ctx.http.get(API_BASE, {
      query: {
        types: "search",
        source: "netease",
        name: keyword,
        count: limit,
        pages: page,
      },
    });
    const list = resp.json();
    return Array.isArray(list) ? list.map(mapTrack) : [];
  },
  explore(ctx, { categoryId, page, limit }) {
    const q = String(categoryId || "热歌").trim() || "热歌";
    const resp = ctx.http.get(API_BASE, {
      query: {
        types: "search",
        source: "netease",
        name: q,
        count: limit,
        pages: page,
      },
    });
    const list = resp.json();
    return Array.isArray(list) ? list.map(mapTrack) : [];
  },
  getStream(ctx, { id, urlId, quality }) {
    const targetId = String(urlId || id || "").trim();
    if (!targetId) return null;
    const br = String(quality || "320").trim() || "320";
    const resp = ctx.http.get(API_BASE, {
      query: {
        types: "url",
        source: "netease",
        id: targetId,
        br,
      },
    });
    const data = resp.json();
    if (!data || !data.url) return null;
    return {
      url: String(data.url),
      bitrate: Number(data.br || 0) || undefined,
      expiresInSecs: 1200,
    };
  },
  getCover(ctx, { coverId }) {
    if (!coverId) return null;
    const resp = ctx.http.get(API_BASE, {
      query: {
        types: "pic",
        source: "netease",
        id: String(coverId),
        size: 500,
      },
    });
    const data = resp.json();
    return data && data.url ? String(data.url) : null;
  },
  getLyrics(ctx, { id, lyricId }) {
    const targetId = String(lyricId || id || "").trim();
    if (!targetId) return null;
    const resp = ctx.http.get(API_BASE, {
      query: {
        types: "lyric",
        source: "netease",
        id: targetId,
      },
    });
    const data = resp.json();
    if (!data || !data.lyric) return null;
    return {
      lyric: String(data.lyric),
      translatedLyric: data.tlyric ? String(data.tlyric) : null,
    };
  },
});
