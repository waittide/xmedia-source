/// <reference path="../types/plugin-sdk.d.ts" />

function pickTitle(attr) {
  const t = (attr && attr.title) || {};
  if (t["zh-hk"]) return t["zh-hk"];
  if (t.zh) return t.zh;
  for (const alt of (attr && attr.altTitles) || []) {
    if (alt && alt["zh-hk"]) return alt["zh-hk"];
    if (alt && alt.zh) return alt.zh;
  }
  if (t.en) return t.en;
  for (const k of Object.keys(t)) {
    if (t[k]) return t[k];
  }
  return "";
}

function pickAuthors(rels) {
  const out = [];
  for (const r of rels || []) {
    if ((r.type === "author" || r.type === "artist") && r.attributes && r.attributes.name) {
      if (!out.includes(r.attributes.name)) out.push(r.attributes.name);
    }
  }
  return out.join(", ");
}

function pickCover(id, rels, size) {
  for (const r of rels || []) {
    if (r.type === "cover_art" && r.attributes && r.attributes.fileName) {
      return `https://uploads.mangadex.org/covers/${id}/${r.attributes.fileName}.${size}.jpg`;
    }
  }
  return undefined;
}

function pickDescription(attr) {
  const d = (attr && attr.description) || {};
  return d["zh-hk"] || d.zh || d.en || undefined;
}

function pickTags(attr, maxCount) {
  const tags = (attr && attr.tags) || [];
  return tags
    .slice(0, maxCount)
    .map((t) => t && t.attributes && t.attributes.name && t.attributes.name.en)
    .filter(Boolean)
    .join(", ");
}

function mapMangaItem(m) {
  const attr = m.attributes || {};
  const rels = m.relationships || [];
  return {
    title: pickTitle(attr),
    author: pickAuthors(rels),
    comicUrl: `https://api.mangadex.org/manga/${m.id}?includes[]=cover_art&includes[]=author`,
    coverUrl: pickCover(m.id, rels, 256),
    intro: pickDescription(attr),
    kind: pickTags(attr, 5),
  };
}

export default definePlugin({
  id: "mangadex-zh",
  name: "MangaDex (中文)",
  version: "2.0.0",
  domain: "comic",
  baseUrl: "https://api.mangadex.org#zh",
  group: "Manga,中文",
  description: "Official MangaDex v5 REST API (简体/繁體中文)",
  checkKeyword: "一拳超人",
  rateLimit: "5/1000",
  weight: 95,
  headers: {
    "User-Agent": "xmedia/0.1.0",
    Accept: "application/json",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  },
  exploreCategories: [
    { title: "热门中文", id: "followedCount" },
    { title: "最新更新", id: "latestUploadedChapter" },
  ],
  settings: [
    {
      key: "dataSaver",
      label: "省流画质 (Data Saver)",
      type: "switch",
      default: true,
      description: "开启后优先加载 MangaDex Data Saver 压缩图片以加快加载速度",
    },
  ],
  search(ctx, { keyword, page }) {
    const offset = (Math.max(1, Number(page || 1)) - 1) * 20;
    const url =
      `https://api.mangadex.org/manga?title=${encodeURIComponent(keyword || "")}` +
      `&limit=20&offset=${offset}&includes[]=cover_art&includes[]=author` +
      `&availableTranslatedLanguage[]=zh&availableTranslatedLanguage[]=zh-hk` +
      `&hasAvailableChapters=true&contentRating[]=safe&contentRating[]=suggestive&order[relevance]=desc`;
    const data = ctx.http.get(url).json();
    return ((data && data.data) || []).map(mapMangaItem);
  },
  explore(ctx, { categoryId, page }) {
    const order = categoryId === "latestUploadedChapter" ? "latestUploadedChapter" : "followedCount";
    const offset = (Math.max(1, Number(page || 1)) - 1) * 20;
    const url =
      `https://api.mangadex.org/manga?limit=20&offset=${offset}` +
      `&includes[]=cover_art&includes[]=author` +
      `&availableTranslatedLanguage[]=zh&availableTranslatedLanguage[]=zh-hk` +
      `&hasAvailableChapters=true&contentRating[]=safe&contentRating[]=suggestive` +
      `&order[${order}]=desc`;
    const data = ctx.http.get(url).json();
    return ((data && data.data) || []).map(mapMangaItem);
  },
  getDetail(ctx, { comicUrl }) {
    const resp = ctx.http.get(comicUrl).json();
    const m = (resp && resp.data) || {};
    const attr = m.attributes || {};
    const rels = m.relationships || [];
    return {
      title: pickTitle(attr),
      author: pickAuthors(rels),
      comicUrl,
      coverUrl: pickCover(m.id, rels, 512),
      intro: pickDescription(attr),
      kind: pickTags(attr, 6),
      status: attr.status ? String(attr.status) : undefined,
      tocUrl: `https://api.mangadex.org/manga/${m.id}/feed?translatedLanguage[]=zh&translatedLanguage[]=zh-hk&limit=500&offset=0&order[volume]=asc&order[chapter]=asc&includeExternalUrl=0`,
      readingDirection: "rtl",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const chapters = [];
    let offset = 0;
    for (let i = 0; i < 20; i++) {
      const pageUrl = tocUrl.replace(/offset=\d+/, `offset=${offset}`);
      const res = ctx.http.get(pageUrl).json();
      const list = (res && res.data) || [];
      for (const c of list) {
        const a = c && c.attributes;
        if (!a || a.externalUrl || Number(a.pages || 0) <= 0) continue;
        const parts = [];
        if (a.volume) parts.push(`Vol.${a.volume}`);
        if (a.chapter) parts.push(`Ch.${a.chapter}`);
        if (a.title) parts.push(a.title);
        if (parts.length === 0) parts.push("Oneshot");
        chapters.push({
          title: parts.join(" "),
          url: `https://api.mangadex.org/at-home/server/${c.id}`,
          updateTime: a.readableAt ? String(a.readableAt).replace(/T.*/, "") : undefined,
        });
      }
      const lim = Number(res.limit || 500);
      const tot = Number(res.total || 0);
      offset += lim;
      if (offset >= tot || list.length === 0) break;
    }
    return chapters;
  },
  getPages(ctx, { chapterUrl }) {
    const res = ctx.http.get(chapterUrl).json();
    const base = String(res.baseUrl || "").replace(/\/+$/, "");
    const ch = res.chapter || {};
    const hash = ch.hash || "";
    const ds = ch.dataSaver || [];
    const full = ch.data || [];
    const preferSaver = ctx.settings.dataSaver !== false;
    const files = preferSaver ? (ds.length > 0 ? ds : full) : full.length > 0 ? full : ds;
    const mode = files === ds && ds.length > 0 ? "data-saver" : "data";
    if (!base || !hash || !files.length) return [];
    return files.map((f) => `${base}/${mode}/${hash}/${f}`);
  },
});
