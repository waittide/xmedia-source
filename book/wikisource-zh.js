/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://zh.wikisource.org";
const API_URL = `${BASE_URL}/w/api.php`;
const PAGE_SIZE = 20;

const DEFAULT_HEADERS = {
  "User-Agent": "XMediaBookPlugin/1.0 (https://github.com/waittide/xmedia-source)",
  Accept: "application/json, text/plain, */*",
  Referer: `${BASE_URL}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${BASE_URL}/`,
};

const CURATED_CLASSICS = [
  { title: "紅樓夢", name: "红楼梦", author: "曹雪芹", kind: "清代 · 章回小说", intro: "中国古典四大名著之一，百二十回章回体长篇白话小说。" },
  { title: "三國演義", name: "三国演义", author: "罗贯中", kind: "明代 · 历史演义", intro: "中国古典四大名著之一，一百二十回历史演义小说。" },
  { title: "西遊記", name: "西游记", author: "吴承恩", kind: "明代 · 神魔小说", intro: "中国古典四大名著之一，百回神魔长篇白话小说。" },
  { title: "水滸傳", name: "水浒传", author: "施耐庵", kind: "元末明初 · 英雄传奇", intro: "中国古典四大名著之一，梁山好汉长篇英雄传奇。" },
  { title: "吶喊", name: "呐喊", author: "鲁迅", kind: "现代 · 短篇小说集", intro: "鲁迅第一部短篇小说集，收录《狂人日记》《孔乙己》《阿Q正传》等十四篇。" },
  { title: "徬徨", name: "彷徨", author: "鲁迅", kind: "现代 · 短篇小说集", intro: "鲁迅第二部短篇小说集，收录《祝福》《伤逝》等十一篇。" },
  { title: "儒林外史", name: "儒林外史", author: "吴敬梓", kind: "清代 · 讽刺小说", intro: "清代长篇讽刺白话小说，五十六回。" },
  { title: "封神演義", name: "封神演义", author: "许仲琳", kind: "明代 · 神魔小说", intro: "明代百回神魔演义长篇小说。" },
];

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2063\ufeff]/g;

function getVariant(ctx) {
  const v = String((ctx && ctx.settings && ctx.settings.variant) || "zh-cn").trim();
  return v === "zh-tw" || v === "zh" ? v : "zh-cn";
}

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

function buildWikiUrl(title) {
  return `${BASE_URL}/wiki/${encodeURIComponent(String(title || "").replace(/ /g, "_"))}`;
}

function parseWikiTitle(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  const m = /zh\.wikisource\.org\/(?:wiki|zh(?:-[a-z]+)?)\/([^?#]+)/i.exec(s);
  if (m) {
    try {
      return decodeURIComponent(m[1]).replace(/_/g, " ").trim();
    } catch {
      return m[1].replace(/_/g, " ").trim();
    }
  }
  if (!/^https?:\/\//i.test(s)) {
    return s.replace(/_/g, " ").trim();
  }
  return "";
}

function wikiApi(ctx, params) {
  const query = {
    format: "json",
    utf8: 1,
    ...(params || {}),
  };
  const resp = ctx.http.get(API_URL, {
    query,
    headers: DEFAULT_HEADERS,
  });
  if (!resp.ok) {
    throw new Error(`中文维基文库请求失败 (HTTP ${resp.status})`);
  }
  let data;
  try {
    data = resp.json();
  } catch {
    const raw = String(resp.text || "").trim().slice(0, 120);
    throw new Error(raw || "中文维基文库返回非 JSON 响应");
  }
  if (data && data.error) {
    throw new Error(String(data.error.info || data.error.code || "维基文库 API 错误"));
  }
  return data;
}

function queryCategoryBooks(ctx, categoryTitle, page) {
  const p = Math.max(1, Number(page || 1));
  if (p > 1) return [];
  const data = wikiApi(ctx, {
    action: "query",
    list: "categorymembers",
    cmtitle: categoryTitle,
    cmnamespace: 0,
    cmlimit: 40,
  });
  const members = (data.query && Array.isArray(data.query.categorymembers) && data.query.categorymembers) || [];
  const books = [];
  const seen = new Set();

  for (const m of members) {
    const rawTitle = String((m && m.title) || "").trim();
    if (!rawTitle) continue;
    // Collapse chapter subpages to root book title
    const rootTitle = rawTitle.includes("/") ? rawTitle.split("/")[0].trim() : rawTitle;
    if (!rootTitle || seen.has(rootTitle)) continue;
    seen.add(rootTitle);

    books.push({
      name: rootTitle,
      bookUrl: buildWikiUrl(rootTitle),
      kind: categoryTitle.replace(/^Category:/i, ""),
    });
  }
  return books;
}

function querySearchBooks(ctx, keyword, page, filters) {
  const kw = String(keyword || "").trim();
  if (!kw) {
    return queryCategoryBooks(ctx, "Category:白話長篇小說", page);
  }
  const f = filters || {};
  const p = Math.max(1, Number(page || 1));
  const offset = (p - 1) * PAGE_SIZE;

  let srsearch = kw;
  if (f.category) {
    srsearch = `${kw} incategory:"${String(f.category)}"`;
  }

  const data = wikiApi(ctx, {
    action: "query",
    list: "search",
    srsearch,
    srnamespace: 0,
    srlimit: PAGE_SIZE,
    sroffset: offset,
  });
  const list = (data.query && Array.isArray(data.query.search) && data.query.search) || [];
  const books = [];
  const seen = new Set();

  for (const item of list) {
    const rawTitle = String((item && item.title) || "").trim();
    if (!rawTitle) continue;
    const rootTitle = rawTitle.includes("/") ? rawTitle.split("/")[0].trim() : rawTitle;
    if (!rootTitle || seen.has(rootTitle)) continue;
    seen.add(rootTitle);

    const snippet = stripTags(item.snippet || "");
    books.push({
      name: rootTitle,
      bookUrl: buildWikiUrl(rootTitle),
      intro: snippet || undefined,
      wordCount: item.wordcount ? `${item.wordcount}字` : undefined,
    });
  }
  return books;
}

function parsePage(ctx, title) {
  const variant = getVariant(ctx);
  const data = wikiApi(ctx, {
    action: "parse",
    page: title,
    prop: "text|displaytitle|categories",
    redirects: 1,
    disableeditsection: 1,
    variant,
  });
  const parsed = data && data.parse;
  if (!parsed) {
    throw new Error(`未找到维基文库页面: ${title}`);
  }
  return parsed;
}

function extractTocFromParsedPage(rootTitle, html) {
  const chapters = [];
  const seen = new Set();
  const prefix = `${rootTitle}/`;
  const altPrefix = `${rootTitle.replace(/ /g, "_")}/`;

  // Scan headings and wiki links in document order
  const tokenRe =
    /<h([234])\b[^>]*>([\s\S]*?)<\/h\1>|<a\b[^>]*href="\/wiki\/([^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  let pendingHeading = "";

  while ((m = tokenRe.exec(html)) !== null) {
    if (m[1]) {
      const headingText = stripTags(m[2]);
      if (headingText && !/^(?:目录|目錄|参见|參見|外部链接|外部連結|注释|註釋|版本)$/.test(headingText)) {
        pendingHeading = headingText;
      }
      continue;
    }

    let decoded;
    try {
      decoded = decodeURIComponent(m[3]).replace(/_/g, " ").trim();
    } catch {
      decoded = m[3].replace(/_/g, " ").trim();
    }

    if (!decoded.startsWith(prefix) && !decoded.startsWith(altPrefix.replace(/_/g, " "))) {
      continue;
    }
    if (seen.has(decoded)) continue;
    seen.add(decoded);

    if (pendingHeading) {
      chapters.push({
        title: pendingHeading,
        url: "",
        isVolume: true,
      });
      pendingHeading = "";
    }

    const linkText = stripTags(m[4]);
    const subName = decoded.slice(prefix.length).trim();
    chapters.push({
      title: linkText || subName || decoded,
      url: buildWikiUrl(decoded),
    });
  }

  return chapters;
}

function extractAuthorFromHtml(html) {
  const m = /id="header_author_text"[^>]*>([\s\S]*?)<\/span>/i.exec(html);
  if (m) return stripTags(m[1]).replace(/^作者\s*[:：]\s*/, "").trim();
  const m2 = /Author:([^"']+)/i.exec(html);
  if (m2) {
    try {
      return decodeURIComponent(m2[1]).replace(/_/g, " ").trim();
    } catch {
      return m2[1].replace(/_/g, " ").trim();
    }
  }
  return "";
}

function formatWikisourceContent(rawHtml, showFootnotes) {
  let html = String(rawHtml || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "")
    // Remove Wikisource header/footer/navigation boilerplate
    .replace(/<div\b[^>]*id="(?:headerContainer|ws-data|toc)"[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<table\b[^>]*class="[^"]*(?:headertemplate|footertemplate|ambox|licenseContainer|ws-noexport)[^"]*"[^>]*>[\s\S]*?<\/table>/gi, "")
    .replace(/<div\b[^>]*class="[^"]*(?:licenseContainer|ws-noexport|mw-editsection|printfooter|noprint|catlinks)[^"]*"[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<p>\s*(?:<a\b[^>]*>(?:回目录|回目錄|上一回|下一回|上一章|下一章|返回目录|返回目錄)<\/a>[\s　|·]*)+<\/p>/gi, "");

  if (!showFootnotes) {
    html = html
      .replace(/<sup\b[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, "")
      .replace(/<ol\b[^>]*class="[^"]*references[^"]*"[^>]*>[\s\S]*?<\/ol>/gi, "");
  }

  // Strip links to keep clean reading text while preserving inner text
  let cleanHtml = html
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, "$1")
    .replace(/<p[^>]*>\s*(?:<br\s*\/?>|\s|&nbsp;)*<\/p>/gi, "")
    .trim();

  let textWork = cleanHtml
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|tr|dd|dt)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const lines = decodeHtmlEntities(textWork)
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[\t \u00a0\u3000]+|[\t \u00a0\u3000]+$/g, ""))
    .filter((line) => line.length > 0 && !/^(?:回目录|回目錄|上一回|下一回)[\s　]*(?:上一回|下一回)?$/.test(line));

  return {
    content: lines.join("\n\n"),
    rawHtml: cleanHtml,
  };
}

export default definePlugin({
  id: "wikisource-zh",
  name: "中文维基文库",
  version: "1.0.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "公版 · 古籍名著",
  description:
    "中文维基文库（zh.wikisource.org）官方 MediaWiki API：收录中国古典四大名著、章回小说、现代公版文学、诗词与古籍，支持分回目录解析与官方繁简转换",
  checkKeyword: "红楼梦",
  rateLimit: "2/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "名著精选", id: "curated" },
    { title: "白话长篇小说", id: "cat:Category:白話長篇小說" },
    { title: "章回小说", id: "cat:Category:章回小說" },
    { title: "明朝小说", id: "cat:Category:明朝小說" },
    { title: "古典小说", id: "cat:Category:古典小说" },
    { title: "近代小说集", id: "cat:Category:小说集" },
    { title: "史部典籍", id: "cat:Category:史部" },
    { title: "集部诗文", id: "cat:Category:集部" },
  ],
  filters: [
    {
      key: "category",
      label: "限定分类",
      type: "select",
      default: "",
      options: [
        { label: "全站检索", value: "" },
        { label: "白话长篇小说", value: "白話長篇小說" },
        { label: "章回小说", value: "章回小說" },
        { label: "明朝小说", value: "明朝小說" },
        { label: "小说集", value: "小说集" },
        { label: "史部", value: "史部" },
        { label: "集部", value: "集部" },
      ],
    },
  ],
  settings: [
    {
      label: "阅读排版",
      type: "group",
      items: [
        {
          key: "variant",
          label: "字形转换",
          type: "select",
          default: "zh-cn",
          options: [
            { label: "简体中文 (zh-cn)", value: "zh-cn" },
            { label: "繁体中文 (zh-tw)", value: "zh-tw" },
            { label: "保留原文 (zh)", value: "zh" },
          ],
        },
        {
          key: "showFootnotes",
          label: "显示校勘注释与脚注",
          type: "switch",
          default: false,
        },
      ],
    },
  ],
  resolveUrl(ctx, { url }) {
    const title = parseWikiTitle(url);
    if (!title) return null;

    if (title.includes("/")) {
      const rootTitle = title.split("/")[0].trim();
      const bookUrl = buildWikiUrl(rootTitle);
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: bookUrl,
        chapterUrl: buildWikiUrl(title),
        title: rootTitle,
      };
    }

    const bookUrl = buildWikiUrl(title);
    return {
      kind: "item",
      bookUrl,
      tocUrl: bookUrl,
      title,
    };
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];

    sections.push({
      id: "curated-classics",
      title: "古典与近代名著精选",
      subtitle: "公版经典直达阅读",
      style: "banner",
      moreCategoryId: "curated",
      items: CURATED_CLASSICS.map((c) => ({
        name: c.name,
        author: c.author,
        bookUrl: buildWikiUrl(c.title),
        kind: c.kind,
        intro: c.intro,
      })),
    });

    const baihua = queryCategoryBooks(ctx, "Category:白話長篇小說", 1).slice(0, 12);
    if (baihua.length > 0) {
      sections.push({
        id: "baihua-novels",
        title: "白话长篇小说",
        subtitle: "维基文库白话长篇分类",
        style: "scroller",
        moreCategoryId: "cat:Category:白話長篇小說",
        items: baihua,
      });
    }

    const zhanghui = queryCategoryBooks(ctx, "Category:章回小說", 1).slice(0, 12);
    if (zhanghui.length > 0) {
      sections.push({
        id: "zhanghui-novels",
        title: "章回小说",
        subtitle: "传统章回体演义与奇书",
        style: "scroller",
        moreCategoryId: "cat:Category:章回小說",
        items: zhanghui,
      });
    }

    const modern = queryCategoryBooks(ctx, "Category:小说集", 1).slice(0, 10);
    if (modern.length > 0) {
      sections.push({
        id: "modern-collections",
        title: "公版小说集",
        subtitle: "近现代作家公版作品集",
        style: "list",
        moreCategoryId: "cat:Category:小说集",
        items: modern,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    return querySearchBooks(ctx, keyword, page, filters);
  },
  explore(ctx, { categoryId, page }) {
    const cat = String(categoryId || "curated").trim();
    if (cat === "curated") {
      if (Number(page || 1) > 1) return [];
      return CURATED_CLASSICS.map((c) => ({
        name: c.name,
        author: c.author,
        bookUrl: buildWikiUrl(c.title),
        kind: c.kind,
        intro: c.intro,
      }));
    }
    if (cat.startsWith("cat:")) {
      return queryCategoryBooks(ctx, cat.slice(4), page);
    }
    return queryCategoryBooks(ctx, "Category:白話長篇小說", page);
  },
  getBookInfo(ctx, { bookUrl }) {
    const title = parseWikiTitle(bookUrl);
    if (!title) {
      throw new Error(`无法识别的维基文库地址: ${bookUrl}`);
    }
    const parsed = parsePage(ctx, title);
    const canonicalTitle = String(parsed.title || title).trim();
    const displayName = stripTags(parsed.displaytitle || canonicalTitle) || canonicalTitle;
    const html = (parsed.text && parsed.text["*"]) || "";
    const author = extractAuthorFromHtml(html);
    const cats = Array.isArray(parsed.categories)
      ? parsed.categories
          .map((c) => String((c && c["*"]) || "").replace(/_/g, " ").trim())
          .filter((c) => c && !/^\d+%$|^PD-|^版本页/.test(c))
      : [];

    const toc = extractTocFromParsedPage(canonicalTitle, html);
    const chapterCount = toc.filter((x) => !x.isVolume).length;
    const introParts = [];
    if (cats.length > 0) introParts.push(`分类：${cats.slice(0, 6).join(" / ")}`);
    if (chapterCount > 0) introParts.push(`收录章节：共 ${chapterCount} 节`);

    const formattedIntro = formatWikisourceContent(html, false).content;
    if (formattedIntro) {
      introParts.push(`\n${formattedIntro.slice(0, 360)}`);
    }

    const normalizedUrl = buildWikiUrl(canonicalTitle);
    return {
      name: displayName,
      author,
      bookUrl: normalizedUrl,
      tocUrl: normalizedUrl,
      intro: introParts.join("\n") || undefined,
      kind: cats.slice(0, 5).join(", ") || undefined,
      lastChapter: chapterCount > 0 ? `共 ${chapterCount} 节` : "单篇全文",
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const title = parseWikiTitle(tocUrl) || parseWikiTitle(book && book.bookUrl);
    if (!title) {
      throw new Error(`无法解析维基文库目录: ${tocUrl}`);
    }
    const parsed = parsePage(ctx, title);
    const canonicalTitle = String(parsed.title || title).trim();
    const html = (parsed.text && parsed.text["*"]) || "";
    const chapters = extractTocFromParsedPage(canonicalTitle, html);

    if (chapters.length > 0) {
      return chapters;
    }

    // Fallback: query subpages via prefix search
    const subData = wikiApi(ctx, {
      action: "query",
      list: "allpages",
      apprefix: `${canonicalTitle}/`,
      apnamespace: 0,
      aplimit: 200,
    });
    const subPages = (subData.query && Array.isArray(subData.query.allpages) && subData.query.allpages) || [];
    if (subPages.length > 0) {
      return subPages.map((p) => {
        const full = String(p.title || "");
        const shortName = full.startsWith(`${canonicalTitle}/`)
          ? full.slice(canonicalTitle.length + 1)
          : full;
        return {
          title: shortName || full,
          url: buildWikiUrl(full),
        };
      });
    }

    // Single-page work (essay, poem, short story)
    return [
      {
        title: stripTags(parsed.displaytitle || canonicalTitle) || canonicalTitle,
        url: buildWikiUrl(canonicalTitle),
      },
    ];
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const title = parseWikiTitle(chapterUrl);
    if (!title) {
      throw new Error(`无法识别的维基文库章节地址: ${chapterUrl}`);
    }
    const parsed = parsePage(ctx, title);
    const html = (parsed.text && parsed.text["*"]) || "";
    const showFootnotes = Boolean(ctx.settings && ctx.settings.showFootnotes);
    const formatted = formatWikisourceContent(html, showFootnotes);
    if (!formatted.content && !formatted.rawHtml) {
      throw new Error("未提取到维基文库正文内容");
    }

    const displayTitle = stripTags(parsed.displaytitle || (chapter && chapter.title) || title);
    return {
      title: displayTitle || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
});
