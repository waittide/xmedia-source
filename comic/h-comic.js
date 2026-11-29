/// <reference path="../types/plugin-sdk.d.ts" />

const HC_IMG = "https://h-comic.link/api";

function unflattenDevalue(arr) {
  const cache = {};
  function resolve(i) {
    if (typeof i !== "number") return i;
    if (i < 0) return null;
    if (Object.prototype.hasOwnProperty.call(cache, i)) return cache[i];
    const v = arr[i];
    if (Array.isArray(v)) {
      if (v.length > 0 && typeof v[0] === "string") {
        cache[i] = v.length > 1 ? resolve(v[1]) : null;
        return cache[i];
      }
      const out = [];
      cache[i] = out;
      for (const item of v) out.push(resolve(item));
      return out;
    }
    if (v && typeof v === "object") {
      const o = {};
      cache[i] = o;
      for (const key of Object.keys(v)) o[key] = resolve(v[key]);
      return o;
    }
    cache[i] = v;
    return v;
  }
  return resolve(0);
}

function parseSvelteData(raw) {
  const nodes = (raw && raw.nodes) || [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n && n.type === "data" && Array.isArray(n.data)) {
      return unflattenDevalue(n.data) || {};
    }
  }
  return {};
}

function mediaServer(c) {
  const s = String((c && c.comic_source) || "nh");
  if (s === "MMCG_SHORT") return `${HC_IMG}/mms`;
  if (s === "MMCG_LONG") return `${HC_IMG}/mml`;
  return `${HC_IMG}/nh`;
}

function coverUrl(c) {
  if (!c) return undefined;
  if (c.thumbnail) return String(c.thumbnail);
  return c.media_id ? `${mediaServer(c)}/${c.media_id}` : undefined;
}

function comicTitle(c) {
  const t = (c && c.title) || {};
  return t.pretty || t.english || t.display || t.japanese || String((c && c.id) || "");
}

function tagNames(c, types, preferZh) {
  const out = [];
  for (const t of (c && c.tags) || []) {
    if (!t || !types.includes(t.type)) continue;
    const n = preferZh && t.name_zh ? t.name_zh : t.name;
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

function formatDate(ts) {
  const n = Number(ts || 0);
  if (!n) return "";
  const d = new Date(n * 1000);
  const pad = (x) => (x < 10 ? "0" : "") + x;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function fetchSvelteData(ctx, url, opts) {
  const resp = ctx.http.get(url, opts);
  if (resp.status >= 400) {
    throw new Error(`H-Comic 请求失败（HTTP ${resp.status}），请检查网络或代理设置`);
  }
  let raw;
  try {
    raw = resp.json();
  } catch {
    throw new Error("H-Comic 返回了非 JSON 内容（可能受网络拦截或站点维护影响）");
  }
  return parseSvelteData(raw);
}

function mapComicItem(c) {
  return {
    title: comicTitle(c),
    comicUrl: `https://h-comic.com/comics/${c.id}/1/__data.json?id=${c.id}`,
    author: tagNames(c, ["artist", "group"], false).join(", "),
    coverUrl: coverUrl(c),
    intro: (c.title && c.title.japanese) || undefined,
    kind: tagNames(c, ["tag"], true).slice(0, 6).join(", "),
    wordCount: `${c.num_pages || 0}P`,
    lastChapter: formatDate(c.upload_date),
  };
}

export default definePlugin({
  id: "h-comic",
  name: "H-Comic",
  version: "2.0.1",
  domain: "comic",
  baseUrl: "https://h-comic.com",
  group: "R18,中文",
  description:
    "H-Comic（https://h-comic.com）中文成人漫画。解析 SvelteKit __data.json（devalue 格式）。",
  checkKeyword: "巨乳",
  rateLimit: "2/1000",
  weight: 50,
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    Accept: "application/json",
    Referer: "https://h-comic.com/",
  },
  mediaHeaders: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    Referer: "https://h-comic.com/",
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  },
  exploreCategories: [
    { title: "最新更新", id: "latest" },
    { title: "全彩", id: "full color" },
    { title: "无修正", id: "uncensored" },
    { title: "巨乳", id: "big breasts" },
    { title: "人妻", id: "milf" },
    { title: "NTR", id: "netorare" },
    { title: "百合", id: "yuri" },
    { title: "单行本", id: "tankoubon" },
    { title: "同人志", id: "doujinshi" },
  ],
  search(ctx, { keyword, page }) {
    const d = fetchSvelteData(ctx, "https://h-comic.com/__data.json", {
      query: { q: keyword, page },
    });
    return (d.comics || []).map(mapComicItem);
  },
  explore(ctx, { categoryId, page }) {
    const query = { page };
    const cat = String(categoryId || "").trim();
    if (cat && cat !== "latest") query.tag = cat;
    const d = fetchSvelteData(ctx, "https://h-comic.com/__data.json", { query });
    return (d.comics || []).map(mapComicItem);
  },
  getDetail(ctx, { comicUrl }) {
    const c = fetchSvelteData(ctx, comicUrl).comic || {};
    const title = comicTitle(c);
    const t = c.title || {};
    const parts = [];
    if (t.display && t.display !== title) parts.push(t.display);
    if (t.english && t.english !== title) parts.push(t.english);
    const parodies = tagNames(c, ["parody"], true);
    const chars = tagNames(c, ["character"], true);
    const langs = tagNames(c, ["language"], false);
    if (parodies.length) parts.push(`原作: ${parodies.join(", ")}`);
    if (chars.length) parts.push(`角色: ${chars.join(", ")}`);
    if (langs.length) parts.push(`语言: ${langs.join(", ")}`);
    parts.push(`页数: ${c.num_pages || 0}`);
    if (c.upload_date) parts.push(`上传: ${formatDate(c.upload_date)}`);

    return {
      title,
      comicUrl,
      tocUrl: comicUrl,
      author: tagNames(c, ["artist", "group"], false).join(", "),
      coverUrl: coverUrl(c),
      intro: parts.join("\n"),
      kind: tagNames(c, ["tag"], true).slice(0, 12).join(", "),
      wordCount: `${c.num_pages || 0}P`,
      readingDirection: "rtl",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const c = fetchSvelteData(ctx, tocUrl).comic || {};
    if (!c || !c.media_id) return [];
    return [
      {
        title: `全本 · ${c.num_pages || 0}P`,
        url: `https://h-comic.com/comics/${c.id}/1/__data.json?id=${c.id}`,
        updateTime: formatDate(c.upload_date),
      },
    ];
  },
  getPages(ctx, { chapterUrl }) {
    const c = fetchSvelteData(ctx, chapterUrl).comic || {};
    if (!c || !c.media_id) return [];
    const base = `${mediaServer(c)}/${c.media_id}/pages/`;
    const n = Number(c.num_pages || 0);
    const pages = [];
    for (let i = 1; i <= n; i++) pages.push(base + i);
    return pages;
  },
});
