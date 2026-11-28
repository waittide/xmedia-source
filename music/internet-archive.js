/// <reference path="../types/plugin-sdk.d.ts" />

function pickValue(v) {
  if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : "";
  return v != null ? String(v) : "";
}

function pickAudioFile(files) {
  if (!Array.isArray(files)) return null;
  const isPublic = (f) => f && f.name && f.private !== "true" && f.private !== true;
  return (
    files.find((f) => isPublic(f) && /\.mp3$/i.test(f.name)) ||
    files.find((f) => isPublic(f) && /\.(ogg|flac|m4a)$/i.test(f.name)) ||
    null
  );
}

function mapDoc(doc) {
  const id = String(doc.identifier || "");
  return {
    id,
    title: pickValue(doc.title),
    artist: pickValue(doc.creator),
    coverUrl: id ? `https://archive.org/services/img/${encodeURIComponent(id)}` : null,
    urlId: id,
    detailUrl: id ? `https://archive.org/metadata/${encodeURIComponent(id)}` : null,
  };
}

export default definePlugin({
  id: "internet-archive-audio",
  name: "Internet Archive Audio",
  version: "2.0.0",
  domain: "music",
  baseUrl: "https://archive.org",
  group: "公版 / 古典",
  description: "Internet Archive 公开音频库（自动过滤 stream_only 与 private 文件），支持搜索、详情与完整 MP3 下载流",
  checkKeyword: "beethoven",
  rateLimit: "4/1000",
  weight: 80,
  headers: {
    "User-Agent": "xmedia/0.1.0",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
  },
  qualities: ["128", "320"],
  exploreCategories: [{ title: "古典精选", id: "classical" }],
  search(ctx, { keyword, page, limit }) {
    const q = `mediatype:audio AND format:"VBR MP3" AND -collection:stream_only AND -access-restricted-item:true AND (${keyword})`;
    const url =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&rows=${limit}&page=${page}&output=json`;
    const data = ctx.http.get(url).json();
    const docs = (data && data.response && data.response.docs) || [];
    return docs.map(mapDoc);
  },
  explore(ctx, { categoryId, page, limit }) {
    const subj = String(categoryId || "classical").trim() || "classical";
    const q = `mediatype:audio AND subject:${subj} AND format:"VBR MP3" AND -collection:stream_only AND -access-restricted-item:true`;
    const url =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
      `&sort[]=downloads+desc&fl[]=identifier&fl[]=title&fl[]=creator&rows=${limit}&page=${page}&output=json`;
    const data = ctx.http.get(url).json();
    const docs = (data && data.response && data.response.docs) || [];
    return docs.map(mapDoc);
  },
  getTrackInfo(ctx, { id, trackId }) {
    const target = String(trackId || id || "").trim();
    const data = ctx.http.get(`https://archive.org/metadata/${encodeURIComponent(target)}`).json();
    const meta = (data && data.metadata) || {};
    const file = pickAudioFile(data && data.files);
    const identifier = String(meta.identifier || target);
    return {
      id: identifier,
      title: pickValue(meta.title),
      artist: pickValue(meta.creator),
      album: pickValue(meta.album) || null,
      durationSecs: file && file.length ? Math.round(Number(file.length)) || undefined : undefined,
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
      urlId: identifier,
    };
  },
  getStream(ctx, { id, urlId }) {
    const target = String(urlId || id || "").trim();
    const data = ctx.http.get(`https://archive.org/metadata/${encodeURIComponent(target)}`).json();
    const file = pickAudioFile(data && data.files);
    const identifier = (data && data.metadata && data.metadata.identifier) || target;
    if (!file || !identifier) return null;
    const encodedPath = String(file.name)
      .split("/")
      .map((p) => encodeURIComponent(p))
      .join("/");
    const extMatch = /\.([a-z0-9]+)$/i.exec(file.name);
    return {
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
      format: extMatch ? extMatch[1].toLowerCase() : "mp3",
      bitrate: file.bitrate ? Math.round(Number(file.bitrate)) : 128,
    };
  },
});
