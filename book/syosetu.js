/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://ncode.syosetu.com";
const API_URL = "https://api.syosetu.com/novelapi/api/";
const PAGE_SIZE = 20;

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
  "Accept-Language": "ja,zh-CN;q=0.9,en;q=0.7",
  Referer: `${BASE_URL}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${BASE_URL}/`,
};

const GENRE_NAMES = {
  101: "异世界〔恋爱〕",
  102: "现实世界〔恋爱〕",
  201: "奇幻〔异世界〕",
  202: "奇幻〔现实〕",
  301: "纯文学",
  302: "人类剧",
  303: "历史",
  304: "推理",
  305: "恐怖",
  306: "动作",
  307: "喜剧",
  401: "VR游戏",
  402: "宇宙",
  403: "空想科学",
  404: "惊悚",
  9901: "童话",
  9902: "诗",
  9903: "散文",
  9999: "其他",
};

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2063\ufeff]/g;

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeHtmlEntities(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "")
      .replace(/<[^>]+>/g, "")
  )
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatWordCount(chars) {
  const n = Number(chars || 0);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, "")}万字`;
  }
  return `${Math.trunc(n)}字`;
}

function formatDate(raw) {
  const s = String(raw || "").trim();
  const m = /(\d{4})[-/](\d{2})[-/](\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

function normalizeNcode(raw) {
  const s = String(raw || "").trim().toLowerCase();
  const m = /(n\d+[a-z]+)/i.exec(s);
  return m ? m[1].toLowerCase() : "";
}

function resolveImageUrl(rawSrc) {
  const s = String(rawSrc || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("/")) return `${BASE_URL}${s}`;
  return `${BASE_URL}/${s}`;
}

function queryApi(ctx, params) {
  const query = {
    out: "json",
    ...(params || {}),
  };
  const resp = ctx.http.get(API_URL, {
    query,
    headers: {
      ...DEFAULT_HEADERS,
      Accept: "application/json, */*",
    },
  });
  if (!resp.ok) {
    throw new Error(`成为小说家吧 API 请求失败 (HTTP ${resp.status})`);
  }
  let data;
  try {
    data = resp.json();
  } catch {
    throw new Error("成为小说家吧 API 返回非 JSON 数据");
  }
  if (!Array.isArray(data) || data.length <= 1) {
    return [];
  }
  return data.slice(1).filter((item) => item && typeof item === "object" && item.ncode);
}

function mapApiNovel(item) {
  const ncode = String(item.ncode || "").toLowerCase();
  const bookUrl = `${BASE_URL}/${ncode}/`;
  const isShort = Number(item.novel_type) === 2;
  const status = isShort ? "短篇" : Number(item.end) === 0 ? "已完结" : "连载中";
  const genreName = GENRE_NAMES[Number(item.genre)] || "";
  const keywords = String(item.keyword || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const kindParts = [genreName, status, ...keywords.slice(0, 5)].filter(Boolean);
  const epCount = Number(item.general_all_no || 0);
  const lastChapter = isShort
    ? "短篇完结"
    : epCount > 0
      ? `全 ${epCount} 话`
      : undefined;

  const stats = [];
  if (item.global_point != null) stats.push(`${item.global_point} pt`);
  if (item.fav_novel_cnt != null) stats.push(`${item.fav_novel_cnt} 收藏`);
  const updated = formatDate(item.general_lastup);
  if (updated) stats.push(`更新：${updated}`);

  const introParts = [];
  if (stats.length > 0) introParts.push(stats.join(" · "));
  if (item.story) introParts.push(`\n${String(item.story).trim()}`);

  return {
    name: String(item.title || "").trim(),
    author: item.writer ? String(item.writer).trim() : "",
    bookUrl,
    intro: introParts.join("\n").replace("\n\n", "\n") || undefined,
    kind: [...new Set(kindParts)].join(", ") || undefined,
    lastChapter,
    wordCount: formatWordCount(item.length),
  };
}

function parseSyosetuRef(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return null;
  let m = /ncode\.syosetu\.com\/(n\d+[a-z]+)\/(\d+)\/?/i.exec(s);
  if (m) {
    return { kind: "chapter", ncode: m[1].toLowerCase(), episode: m[2] };
  }
  m = /ncode\.syosetu\.com\/(n\d+[a-z]+)\/?/i.exec(s);
  if (m) {
    return { kind: "item", ncode: m[1].toLowerCase() };
  }
  const bare = normalizeNcode(s);
  if (bare && bare === s.toLowerCase()) {
    return { kind: "item", ncode: bare };
  }
  return null;
}

function parseTocPage(html) {
  const entries = [];
  const tokenRe =
    /<div\b[^>]*class="[^"]*p-eplist__chapter-title[^"]*"[^>]*>([\s\S]*?)<\/div>|<div\b[^>]*class="[^"]*p-eplist__sublist[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?=<div\b[^>]*class="[^"]*p-eplist__|<\/div>)/gi;

  // Fallback robust scanner: iterate chapter-title and sublist blocks in document order
  const simpleRe =
    /<div\b[^>]*class="[^"]*p-eplist__chapter-title[^"]*"[^>]*>([\s\S]*?)<\/div>|<a\b[^>]*href="(\/n\d+[a-z]+\/\d+\/?)"[^>]*class="[^"]*p-eplist__subtitle[^"]*"[^>]*>([\s\S]*?)<\/a>([\s\S]{0,400}?)(?=<div\b[^>]*class="[^"]*p-eplist__|<\/div>\s*<\/div>|$)/gi;

  let m;
  while ((m = simpleRe.exec(html)) !== null) {
    if (m[1] != null) {
      const volTitle = stripTags(m[1]);
      if (volTitle) {
        entries.push({ title: volTitle, url: "", isVolume: true });
      }
    } else if (m[2]) {
      const href = m[2].replace(/\/?$/, "/");
      const title = stripTags(m[3]);
      if (!title) continue;
      const tail = m[4] || "";
      const dateMatch = /(\d{4}\/\d{2}\/\d{2})/.exec(tail);
      entries.push({
        title,
        url: `${BASE_URL}${href}`,
        updateTime: dateMatch ? dateMatch[1].replace(/\//g, "-") : undefined,
      });
    }
  }

  let nextUrl = "";
  const nextMatch =
    /<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*c-pager__item--next[^"]*"/i.exec(html) ||
    /<a\b[^>]*class="[^"]*c-pager__item--next[^"]*"[^>]*href="([^"]+)"/i.exec(html);
  if (nextMatch) {
    const rawNext = decodeHtmlEntities(nextMatch[1]).trim();
    nextUrl = rawNext.startsWith("http")
      ? rawNext
      : rawNext.startsWith("/")
        ? `${BASE_URL}${rawNext}`
        : `${BASE_URL}/${rawNext}`;
  }

  // Silence unused regex lint if any
  void tokenRe;
  return { entries, nextUrl };
}

function processRubyHtml(html, rubyStyle) {
  if (rubyStyle === "html") return html;
  return html.replace(/<ruby\b[^>]*>([\s\S]*?)<\/ruby>/gi, (_, inner) => {
    const rtMatch = /<rt\b[^>]*>([\s\S]*?)<\/rt>/i.exec(inner);
    const rt = rtMatch ? stripTags(rtMatch[1]) : "";
    const base = stripTags(
      inner
        .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, "")
        .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, "")
    );
    if (rubyStyle === "plain" || !rt) return escapeHtml(base);
    return escapeHtml(`${base}(${rt})`);
  });
}

function formatNovelSectionHtml(rawSectionHtml, showImages, rubyStyle) {
  let html = String(rawSectionHtml || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "");

  html = html.replace(/<img\b([^>]*)>/gi, (_, attrs) => {
    if (!showImages) return "";
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const rawSrc = srcMatch ? decodeHtmlEntities(srcMatch[1] || srcMatch[2] || srcMatch[3] || "") : "";
    const resolved = resolveImageUrl(rawSrc);
    if (!resolved) return "";
    return `<img src="${escapeHtml(resolved)}" alt="插画" />`;
  });

  const cleanHtml = processRubyHtml(html, rubyStyle)
    .replace(/<p[^>]*>\s*(?:<br\s*\/?>|\s|&nbsp;)*<\/p>/gi, "")
    .trim();

  let textWork = processRubyHtml(html, rubyStyle === "plain" ? "plain" : "paren");
  if (showImages) {
    textWork = textWork.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi, "\n[插图: $1]\n");
  }
  textWork = textWork
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const lines = decodeHtmlEntities(textWork)
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[\t \u00a0\u3000]+|[\t \u00a0\u3000]+$/g, ""))
    .filter(Boolean);

  return {
    text: lines.join("\n\n"),
    html: cleanHtml,
  };
}

function extractTextBlocks(html) {
  const blocks = { preface: "", body: "", afterword: "" };
  const divRe = /<div\b[^>]*class="([^"]*p-novel__text[^"]*)"[^>]*>([\s\S]*?)<\/div>/gi;
  let m;
  while ((m = divRe.exec(html)) !== null) {
    const cls = m[1] || "";
    const inner = m[2] || "";
    if (cls.includes("--preface")) {
      blocks.preface += inner;
    } else if (cls.includes("--afterword")) {
      blocks.afterword += inner;
    } else if (cls.includes("js-novel-text")) {
      blocks.body += inner;
    }
  }
  return blocks;
}

export default definePlugin({
  id: "syosetu",
  name: "成为小说家吧 (Syosetu)",
  version: "1.1.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "日轻 · 原站",
  description:
    "小説家になろう（Syosetu）官方 JSON API + 原站直连：支持日/周/月/年/综合排行榜、全流派与完结状态筛选、自动翻页目录及原文正文（支持注音 Ruby 与作者前后记开关）",
  checkKeyword: "転生",
  rateLimit: "3/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "每日热门榜", id: "order:dailypoint" },
    { title: "每周热门榜", id: "order:weeklypoint" },
    { title: "每月热门榜", id: "order:monthlypoint" },
    { title: "累计综合榜", id: "order:hyoka" },
    { title: "最多书签榜", id: "order:favnovelcnt" },
    { title: "最新更新", id: "order:new" },
    { title: "异世界奇幻", id: "genre:201" },
    { title: "异世界恋爱", id: "genre:101" },
    { title: "现实世界奇幻", id: "genre:202" },
    { title: "VR 游戏", id: "genre:401" },
    { title: "空想科学 (SF)", id: "genre:403" },
    { title: "推理悬疑", id: "genre:304" },
  ],
  filters: [
    {
      key: "genre",
      label: "流派",
      type: "select",
      default: "",
      options: [
        { label: "全部流派", value: "" },
        { label: "异世界〔奇幻〕", value: "201" },
        { label: "现实世界〔奇幻〕", value: "202" },
        { label: "异世界〔恋爱〕", value: "101" },
        { label: "现实世界〔恋爱〕", value: "102" },
        { label: "VR 游戏", value: "401" },
        { label: "空想科学 (SF)", value: "403" },
        { label: "宇宙", value: "402" },
        { label: "推理", value: "304" },
        { label: "恐怖", value: "305" },
        { label: "动作", value: "306" },
        { label: "喜剧", value: "307" },
        { label: "历史", value: "303" },
        { label: "纯文学", value: "301" },
      ],
    },
    {
      key: "type",
      label: "连载状态",
      type: "select",
      default: "",
      options: [
        { label: "全部", value: "" },
        { label: "连载中", value: "r" },
        { label: "已完结连载", value: "er" },
        { label: "短篇", value: "t" },
        { label: "全部已完结", value: "ter" },
      ],
    },
    {
      key: "order",
      label: "排序",
      type: "sort",
      default: "hyoka",
      canAscend: false,
      options: [
        { label: "综合评分", value: "hyoka" },
        { label: "日榜积分", value: "dailypoint" },
        { label: "周榜积分", value: "weeklypoint" },
        { label: "月榜积分", value: "monthlypoint" },
        { label: "最多书签", value: "favnovelcnt" },
        { label: "最新更新", value: "new" },
      ],
    },
  ],
  settings: [
    {
      label: "阅读排版",
      type: "group",
      items: [
        {
          key: "rubyStyle",
          label: "日文注音（Ruby）显示",
          type: "select",
          default: "html",
          options: [
            { label: "保留 Ruby 上标", value: "html" },
            { label: "括号标注 汉字(假名)", value: "paren" },
            { label: "隐藏注音", value: "plain" },
          ],
        },
        {
          key: "showAuthorNotes",
          label: "显示作者前记与后记",
          type: "switch",
          default: true,
        },
        {
          key: "showImages",
          label: "显示章节插图",
          type: "switch",
          default: true,
        },
      ],
    },
  ],
  resolveUrl(ctx, { url }) {
    const ref = parseSyosetuRef(url);
    if (!ref) return null;

    const list = queryApi(ctx, { ncode: ref.ncode, lim: 1 });
    const item = list[0];
    const bookUrl = `${BASE_URL}/${ref.ncode}/`;
    const title = item ? String(item.title || "").trim() : ref.ncode;
    const author = item && item.writer ? String(item.writer).trim() : undefined;

    if (ref.kind === "chapter") {
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: bookUrl,
        chapterUrl: `${BASE_URL}/${ref.ncode}/${ref.episode}/`,
        title,
        author,
      };
    }

    return {
      kind: "item",
      bookUrl,
      tocUrl: bookUrl,
      title,
      author,
    };
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];

    const daily = queryApi(ctx, { order: "dailypoint", lim: 8 }).map(mapApiNovel);
    if (daily.length > 0) {
      sections.push({
        id: "daily-banner",
        title: "每日热门榜",
        subtitle: "成為小説家吧 综合日榜",
        style: "banner",
        moreCategoryId: "order:dailypoint",
        items: daily,
      });
    }

    const weekly = queryApi(ctx, { order: "weeklypoint", lim: 12 }).map(mapApiNovel);
    if (weekly.length > 0) {
      sections.push({
        id: "weekly",
        title: "每周热门榜",
        subtitle: "本周人气上升最快",
        style: "scroller",
        moreCategoryId: "order:weeklypoint",
        items: weekly,
      });
    }

    const isekai = queryApi(ctx, { genre: "201", order: "monthlypoint", lim: 12 }).map(mapApiNovel);
    if (isekai.length > 0) {
      sections.push({
        id: "isekai-fantasy",
        title: "异世界奇幻精选",
        subtitle: "异世界奇幻月度热门",
        style: "scroller",
        moreCategoryId: "genre:201",
        items: isekai,
      });
    }

    const topRated = queryApi(ctx, { order: "hyoka", lim: 10 }).map(mapApiNovel);
    if (topRated.length > 0) {
      sections.push({
        id: "top-rated",
        title: "累计综合榜",
        subtitle: "历史高分经典长篇",
        style: "list",
        moreCategoryId: "order:hyoka",
        items: topRated,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const f = filters || {};
    const p = Math.max(1, Number(page || 1));
    const st = (p - 1) * PAGE_SIZE + 1;
    // Syosetu API caps st at 2000
    if (st > 2000) return [];

    const rawOrder = f.order && typeof f.order === "object" ? f.order.value : f.order;
    const params = {
      lim: PAGE_SIZE,
      st,
      order: rawOrder ? String(rawOrder) : "hyoka",
    };
    const kw = String(keyword || "").trim();
    if (kw) params.word = kw;
    if (f.genre) params.genre = String(f.genre);
    if (f.type) params.type = String(f.type);

    return queryApi(ctx, params).map(mapApiNovel);
  },
  explore(ctx, { categoryId, page }) {
    const cat = String(categoryId || "order:dailypoint").trim();
    const p = Math.max(1, Number(page || 1));
    const st = (p - 1) * PAGE_SIZE + 1;
    if (st > 2000) return [];

    const params = { lim: PAGE_SIZE, st, order: "dailypoint" };
    if (cat.startsWith("order:")) {
      params.order = cat.slice(6);
    } else if (cat.startsWith("genre:")) {
      params.genre = cat.slice(6);
      params.order = "monthlypoint";
    }
    return queryApi(ctx, params).map(mapApiNovel);
  },
  getBookInfo(ctx, { bookUrl }) {
    const ref = parseSyosetuRef(bookUrl);
    if (!ref) {
      throw new Error(`无法识别的成为小说家吧作品地址: ${bookUrl}`);
    }
    const list = queryApi(ctx, { ncode: ref.ncode, lim: 1 });
    if (list.length === 0) {
      throw new Error(`未找到作品 ${ref.ncode}（可能已删除或为 R18 站作品）`);
    }
    const item = list[0];
    const mapped = mapApiNovel(item);
    const meta = [];
    meta.push(`Ncode：${String(item.ncode || "").toUpperCase()}`);
    const genreName = GENRE_NAMES[Number(item.genre)];
    if (genreName) meta.push(`流派：${genreName}`);
    const isShort = Number(item.novel_type) === 2;
    meta.push(`状态：${isShort ? "短篇" : Number(item.end) === 0 ? "已完结" : "连载中"}`);

    const stats = [];
    if (mapped.wordCount) stats.push(mapped.wordCount);
    if (item.general_all_no) stats.push(`${item.general_all_no} 话`);
    if (item.global_point != null) stats.push(`${item.global_point} pt`);
    if (item.fav_novel_cnt != null) stats.push(`${item.fav_novel_cnt} 收藏`);
    if (stats.length > 0) meta.push(`数据：${stats.join(" · ")}`);

    const kwList = String(item.keyword || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (kwList.length > 0) meta.push(`标签：${kwList.join(" / ")}`);
    if (item.story) meta.push(`\n${String(item.story).trim()}`);

    return {
      ...mapped,
      tocUrl: mapped.bookUrl,
      intro: meta.join("\n"),
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const ref = parseSyosetuRef(tocUrl) || parseSyosetuRef(book && book.bookUrl);
    if (!ref) {
      throw new Error(`无法解析目录地址: ${tocUrl}`);
    }

    const chapters = [];
    let currentUrl = `${BASE_URL}/${ref.ncode}/`;
    const visited = new Set();

    for (let pageGuard = 0; pageGuard < 15; pageGuard++) {
      if (!currentUrl || visited.has(currentUrl)) break;
      visited.add(currentUrl);
      const resp = ctx.http.get(currentUrl, { headers: DEFAULT_HEADERS });
      if (!resp.ok) {
        if (chapters.length > 0) break;
        throw new Error(`获取目录失败 (HTTP ${resp.status})`);
      }
      const html = String(resp.text || "");
      const { entries, nextUrl } = parseTocPage(html);
      if (entries.length === 0 && pageGuard === 0) {
        // Short story: content lives directly on the book URL
        const title =
          stripTags(ctx.html.selectText(html, "h1.p-novel__title@text")) ||
          (book && book.name) ||
          "正文";
        return [
          {
            title,
            url: `${BASE_URL}/${ref.ncode}/`,
          },
        ];
      }
      chapters.push(...entries);
      currentUrl = nextUrl;
    }

    return chapters;
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const ref = parseSyosetuRef(chapterUrl);
    if (!ref) {
      throw new Error(`无法识别的章节地址: ${chapterUrl}`);
    }
    const targetUrl =
      ref.kind === "chapter"
        ? `${BASE_URL}/${ref.ncode}/${ref.episode}/`
        : `${BASE_URL}/${ref.ncode}/`;
    const resp = ctx.http.get(targetUrl, { headers: DEFAULT_HEADERS });
    if (!resp.ok) {
      throw new Error(`获取章节正文失败 (HTTP ${resp.status})`);
    }
    const html = String(resp.text || "");
    const blocks = extractTextBlocks(html);
    if (!blocks.body.trim()) {
      throw new Error("未找到章节正文内容");
    }

    const showImages = !(ctx.settings && ctx.settings.showImages === false);
    const showAuthorNotes = !(ctx.settings && ctx.settings.showAuthorNotes === false);
    const rubyStyle = String((ctx.settings && ctx.settings.rubyStyle) || "html");

    const textParts = [];
    const htmlParts = [];

    if (showAuthorNotes && blocks.preface.trim()) {
      const pre = formatNovelSectionHtml(blocks.preface, showImages, rubyStyle);
      if (pre.text) {
        textParts.push(`【作者前记】\n${pre.text}\n────────`);
        htmlParts.push(`<blockquote>${pre.html}</blockquote><hr />`);
      }
    }

    const main = formatNovelSectionHtml(blocks.body, showImages, rubyStyle);
    if (main.text) textParts.push(main.text);
    if (main.html) htmlParts.push(main.html);

    if (showAuthorNotes && blocks.afterword.trim()) {
      const aft = formatNovelSectionHtml(blocks.afterword, showImages, rubyStyle);
      if (aft.text) {
        textParts.push(`────────\n【作者后记】\n${aft.text}`);
        htmlParts.push(`<hr /><blockquote>${aft.html}</blockquote>`);
      }
    }

    const title = String(
      ctx.html.selectText(html, "h1.p-novel__title@text") || (chapter && chapter.title) || ""
    ).trim();

    return {
      title: title || undefined,
      content: textParts.join("\n\n"),
      rawHtml: htmlParts.join("\n"),
    };
  },
  getComments(ctx, { targetId, detailUrl, bookUrl, chapterUrl, page }) {
    const ref = parseSyosetuRef(chapterUrl || detailUrl || bookUrl || targetId);
    if (!ref || !ref.ncode) return { items: [], total: 0, hasMore: false };
    const novelResp = ctx.http.get(`${BASE_URL}/${ref.ncode}/`, { headers: DEFAULT_HEADERS });
    if (!novelResp.ok) return { items: [], total: 0, hasMore: false };
    const impMatch = /novelcom\.syosetu\.com\/impression\/list\/ncode\/(\d+)\//i.exec(
      String(novelResp.text || "")
    );
    if (!impMatch) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    const epPart = ref.kind === "chapter" && ref.episode ? `no/${ref.episode}/` : "";
    const impUrl = `https://novelcom.syosetu.com/impression/list/ncode/${impMatch[1]}/${epPart}`;
    const impResp = ctx.http.get(impUrl, {
      query: pn > 1 ? { p: pn } : undefined,
      headers: DEFAULT_HEADERS,
    });
    if (!impResp.ok) return { items: [], total: 0, hasMore: false };
    const html = String(impResp.text || "");
    const cards = ctx.html.selectList(html, ".c-panel, .waku");
    const items = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const body =
        String(
          ctx.html.selectText(
            card,
            ".c-panel__body@text || .p-impression__comment@text || .comment@text"
          ) || ""
        ).trim();
      if (!body) continue;
      const author =
        String(
          ctx.html.selectText(
            card,
            ".c-panel__header a@text || .p-impression__writer@text || .comment_authorbox a@text"
          ) || ""
        ).trim() || "なろう読者";
      const createdAt =
        String(
          ctx.html.selectText(
            card,
            ".c-panel__date@text || .p-impression__date@text || .comment_info@text"
          ) || ""
        ).trim() || undefined;
      items.push({
        id: `syo-${pn}-${i}`,
        author,
        content: body,
        createdAt,
        likes: 0,
        replyCount: 0,
      });
    }
    const hasMore = /c-pager__item--next|nextlink/i.test(html) && items.length > 0;
    return { items, hasMore };
  },
});
