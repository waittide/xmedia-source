/// <reference path="../types/plugin-sdk.d.ts" />

function thumbUrl(p) {
  if (!p) return undefined;
  return `https://t1.nhentai.net/${String(p).replace(/^\/+/, "")}`;
}

function imageUrl(p) {
  return `https://i1.nhentai.net/${String(p).replace(/^\/+/, "")}`;
}

function tagNames(g, types) {
  const out = [];
  for (const t of (g && g.tags) || []) {
    if (t && types.includes(t.type) && t.name && !out.includes(t.name)) {
      out.push(t.name);
    }
  }
  return out;
}

function artistFromTitle(t) {
  const m = /^\s*[\[(]([^\]\)]+)[\])]/.exec(String(t || ""));
  return m ? m[1] : "";
}

function formatDate(ts) {
  const n = Number(ts || 0);
  if (!n) return "";
  const d = new Date(n * 1000);
  const pad = (x) => (x < 10 ? "0" : "") + x;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function fetchNhentaiJson(ctx, url, opts) {
  const resp = ctx.http.get(url, opts);
  if (resp.status === 429) {
    throw new Error("nhentai 触发匿名访问速率限制（HTTP 429），请稍后重试");
  }
  if (resp.status === 403 || resp.status === 503) {
    throw new Error(`nhentai 访问受限（HTTP ${resp.status}），可能被 Cloudflare 拦截或需要代理`);
  }
  if (resp.status >= 400) {
    throw new Error(`nhentai 请求失败（HTTP ${resp.status}）`);
  }
  try {
    return resp.json() || {};
  } catch {
    throw new Error("nhentai 返回了非 JSON 响应（可能受网络/代理或 Cloudflare 验证影响）");
  }
}

function mapSearchItem(g) {
  const title = g.english_title || g.japanese_title || String(g.id);
  return {
    title,
    comicUrl: `https://nhentai.net/api/v2/galleries/${g.id}`,
    author: artistFromTitle(title),
    coverUrl: thumbUrl(g.thumbnail),
    intro: g.japanese_title || undefined,
    wordCount: `${g.num_pages || 0}P`,
    lastChapter: `#${g.id}`,
  };
}

export default definePlugin({
  id: "nhentai",
  name: "nhentai",
  version: "2.1.0",
  domain: "comic",
  baseUrl: "https://nhentai.net",
  group: "R18,Doujinshi",
  description:
    "nhentai 官方 REST API v2（https://nhentai.net/api/v2/docs）。匿名访问有速率限制。",
  checkKeyword: "full color",
  rateLimit: "1/2500",
  weight: 50,
  headers: {
    "User-Agent": "xmedia/0.1.0 (https://github.com/waittide/xmedia)",
    Accept: "application/json",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0 (https://github.com/waittide/xmedia)",
    Referer: "https://nhentai.net/",
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  },
  exploreCategories: [
    { title: "最新上传", id: "date|" },
    { title: "今日热门", id: "popular-today|" },
    { title: "本周热门", id: "popular-week|" },
    { title: "本月热门", id: "popular-month|" },
    { title: "历史最热", id: "popular|" },
    { title: "中文 · 最新", id: "date|language:chinese" },
    { title: "中文 · 本周热门", id: "popular-week|language:chinese" },
    { title: "英文 · 最新", id: "date|language:english" },
    { title: "日文 · 最新", id: "date|language:japanese" },
    { title: "全彩", id: 'popular-week|tag:"full color"' },
  ],
  search(ctx, { keyword, page }) {
    const data = fetchNhentaiJson(ctx, "https://nhentai.net/api/v2/search", {
      query: { query: String(keyword || "").trim() || "*", sort: "date", page },
    });
    const list = (data && data.result) || [];
    return list.map(mapSearchItem);
  },
  explore(ctx, { categoryId, page }) {
    const raw = String(categoryId || "date|");
    const idx = raw.indexOf("|");
    const sort = idx >= 0 ? raw.slice(0, idx) : "date";
    const filter = idx >= 0 ? raw.slice(idx + 1).trim() : "";
    const query = filter || "*";
    const data = fetchNhentaiJson(ctx, "https://nhentai.net/api/v2/search", {
      query: { query, sort, page },
    });
    const list = (data && data.result) || [];
    return list.map(mapSearchItem);
  },
  getDetail(ctx, { comicUrl }) {
    const g = fetchNhentaiJson(ctx, comicUrl);
    const t = g.title || {};
    const title = t.english || t.pretty || t.japanese || String(g.id);
    const introParts = [];
    if (t.japanese) introParts.push(t.japanese);
    const parodies = tagNames(g, ["parody"]);
    const chars = tagNames(g, ["character"]);
    const langs = tagNames(g, ["language"]);
    const cats = tagNames(g, ["category"]);
    if (parodies.length) introParts.push(`原作: ${parodies.join(", ")}`);
    if (chars.length) introParts.push(`角色: ${chars.join(", ")}`);
    if (langs.length) introParts.push(`语言: ${langs.join(", ")}`);
    if (cats.length) introParts.push(`分类: ${cats.join(", ")}`);
    introParts.push(`页数: ${g.num_pages || 0}`);
    introParts.push(`ID: ${g.id}`);

    const coverPath = (g.cover && g.cover.path) || (g.thumbnail && g.thumbnail.path);
    return {
      title,
      comicUrl,
      tocUrl: comicUrl,
      author: tagNames(g, ["artist", "group"]).join(", "),
      coverUrl: thumbUrl(coverPath),
      intro: introParts.join("\n"),
      kind: tagNames(g, ["tag"]).slice(0, 12).join(", "),
      wordCount: `${g.num_pages || 0}P`,
      readingDirection: "rtl",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const g = fetchNhentaiJson(ctx, tocUrl);
    return [
      {
        title: `全本 · ${g.num_pages || 0}P`,
        url: `https://nhentai.net/api/v2/galleries/${g.id}`,
        updateTime: formatDate(g.upload_date),
      },
    ];
  },
  getPages(ctx, { chapterUrl }) {
    const g = fetchNhentaiJson(ctx, chapterUrl);
    return (g.pages || []).map((p) => imageUrl(p.path));
  },
  getComments(ctx, { targetId, detailUrl, comicUrl, chapterUrl, page }) {
    const m = /(\d+)/.exec(String(detailUrl || comicUrl || chapterUrl || targetId || ""));
    if (!m) return { items: [], total: 0, hasMore: false };
    const data = fetchNhentaiJson(ctx, `https://nhentai.net/api/v2/galleries/${m[1]}/comments`);
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data && data.result)
        ? data.result
        : Array.isArray(data && data.comments)
          ? data.comments
          : [];
    const pn = Math.max(1, Number(page || 1));
    const pageSize = 20;
    const start = (pn - 1) * pageSize;
    const mapped = list
      .map((c, idx) => {
        const body = String((c && (c.body || c.comment)) || "").trim();
        if (!body) return null;
        const poster = (c && c.poster) || {};
        const rawAv = poster.avatar_url ? String(poster.avatar_url).trim() : "";
        const avatarUrl = rawAv
          ? /^https?:\/\//i.test(rawAv)
            ? rawAv
            : `https://i1.nhentai.net/${rawAv.replace(/^\/+/, "")}`
          : undefined;
        return {
          id: String((c && c.id) || `nh-${idx}`),
          author: String(poster.username || "nhentai user").trim(),
          avatarUrl,
          content: body,
          createdAt: Number((c && c.post_date) || 0) || undefined,
          likes: 0,
          replyCount: 0,
        };
      })
      .filter(Boolean);
    return {
      items: mapped.slice(start, start + pageSize),
      total: mapped.length,
      hasMore: start + pageSize < mapped.length,
    };
  },
});
