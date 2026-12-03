/// <reference path="../types/plugin-sdk.d.ts" />

function pickValue(v) {
  if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : "";
  return v != null ? String(v) : "";
}

function mapDoc(doc) {
  const id = String(doc.identifier || "");
  return {
    vodId: id,
    title: pickValue(doc.title),
    coverUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
    year: doc.year ? String(doc.year) : undefined,
    detailUrl: `https://archive.org/metadata/${encodeURIComponent(id)}`,
  };
}

export default definePlugin({
  id: "internet-archive-video",
  name: "Internet Archive Video",
  version: "2.1.0",
  domain: "video",
  baseUrl: "https://archive.org",
  group: "影视 · 开源公共",
  description: "Internet Archive 公共领域影视，支持集合浏览、搜索与 Range MP4 直连",
  checkKeyword: "Big Buck Bunny",
  rateLimit: "4/1000",
  coverAspect: "4:3",
  weight: 88,
  headers: {
    "User-Agent": "xmedia/0.1.0",
    Accept: "application/json",
  },
  exploreCategories: [
    { id: "opensource_movies", name: "Open Source Movies" },
    { id: "animationandcartoons", name: "Animation & Cartoons" },
    { id: "feature_films", name: "Feature Films" },
    { id: "classic_tv", name: "Classic TV" },
    { id: "prelinger", name: "Prelinger Archives" },
  ].map((c) => ({ title: c.name, id: c.id })),
  search(ctx, { keyword, page }) {
    const q = `mediatype:movies AND format:("MPEG4" OR "h.264") AND (${keyword})`;
    const url =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
      `&fl[]=identifier,title,year,creator,description&sort[]=downloads+desc&rows=20&page=${Math.max(
        1,
        Number(page || 1)
      )}&output=json`;
    const data = ctx.http.get(url).json();
    const docs = (data && data.response && data.response.docs) || [];
    return docs.map(mapDoc);
  },
  browse(ctx, { categoryId, page }) {
    const q =
      'mediatype:movies AND format:("MPEG4" OR "h.264")' +
      (categoryId ? ` AND collection:${categoryId}` : "");
    const url =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
      `&fl[]=identifier,title,year,creator,description&sort[]=downloads+desc&rows=20&page=${Math.max(
        1,
        Number(page || 1)
      )}&output=json`;
    const data = ctx.http.get(url).json();
    const docs = (data && data.response && data.response.docs) || [];
    const total = data && data.response && data.response.numFound != null ? Number(data.response.numFound) : undefined;
    return {
      items: docs.map(mapDoc),
      total: Number.isFinite(total) ? total : undefined,
      pageCount: Number.isFinite(total) ? Math.max(1, Math.ceil(total / 20)) : undefined,
    };
  },
  getDetail(ctx, { vodId, detailUrl }) {
    const url =
      detailUrl || `https://archive.org/metadata/${encodeURIComponent(String(vodId || ""))}`;
    const data = ctx.http.get(url).json();
    const meta = (data && data.metadata) || {};
    const host = data.d1 || data.server || "archive.org";
    const dir = data.dir || "";
    const files = Array.isArray(data.files) ? data.files : [];
    const mp4s = files.filter((f) => f && f.name && /\.mp4$/i.test(String(f.name)));
    mp4s.sort((a, b) => {
      const sa = a.source === "derivative" ? 0 : 1;
      const sb = b.source === "derivative" ? 0 : 1;
      return sa - sb;
    });
    const episodes = mp4s.slice(0, 12).map((f) => {
      const cleanPath = String(f.name)
        .split("/")
        .map(encodeURIComponent)
        .join("/");
      return {
        name: String(f.name).split("/").pop() || "video.mp4",
        playUrl: `https://${host}${dir}/${cleanPath}`,
      };
    });
    const identifier = String(meta.identifier || vodId || "");
    return {
      id: identifier,
      title: pickValue(meta.title) || identifier,
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
      intro: pickValue(meta.description) || undefined,
      director: pickValue(meta.creator) || undefined,
      year: pickValue(meta.year) || undefined,
      playGroups: episodes.length > 0 ? [{ name: "MP4", episodes }] : [],
    };
  },
  getPlayInfo(_ctx, { playUrl }) {
    return { streamUrl: playUrl, streamType: "mp4" };
  },
});
