/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://standardebooks.org";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: `${BASE_URL}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${BASE_URL}/`,
};

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2063\ufeff]/g;
const FRONTMATTER_SLUGS = new Set([
  "titlepage",
  "imprint",
  "colophon",
  "uncopyright",
  "halftitlepage",
]);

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

function resolveUrlPath(raw, base) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("/")) return `${BASE_URL}${s}`;
  const cleanBase = String(base || BASE_URL).replace(/\/+$/, "");
  return `${cleanBase}/${s.replace(/^\/+/, "")}`;
}

function fetchPage(ctx, pathOrUrl, query) {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${BASE_URL}${pathOrUrl}`;
  const resp = ctx.http.get(url, { query, headers: DEFAULT_HEADERS });
  if (!resp.ok) {
    throw new Error(`Standard Ebooks 请求失败 (HTTP ${resp.status})`);
  }
  return String(resp.text || "");
}

function parseBookList(ctx, html) {
  const items = ctx.html.selectList(html, 'li[typeof="schema:Book"]');
  const books = [];
  const seen = new Set();

  for (const li of items) {
    const aboutMatch = /\babout\s*=\s*"([^"]+)"/i.exec(li);
    const firstHref = String(
      (aboutMatch && resolveUrlPath(aboutMatch[1], BASE_URL)) ||
        ctx.html.selectText(li, 'p:not(.author) a[property="schema:url"]@href', BASE_URL) ||
        ""
    )
      .split("\n")[0]
      .trim();
    if (!firstHref) continue;
    const bookUrl = firstHref.replace(/\/+$/, "");
    if (!/\/ebooks\/[^/]+\/[^/]+/i.test(bookUrl) || seen.has(bookUrl)) continue;
    seen.add(bookUrl);

    const name = String(
      ctx.html.selectText(li, 'p:not(.author) span[property="schema:name"]@text') ||
        ctx.html.selectText(li, 'p:not(.author) a@text') ||
        ""
    )
      .split("\n")[0]
      .trim();
    if (!name) continue;

    const authorNodes = ctx.html.selectList(li, 'p.author span[property="schema:name"]');
    const authors = authorNodes.map((n) => stripTags(n)).filter(Boolean);
    const author = authors.join(", ") || String(ctx.html.selectText(li, "p.author@text") || "").trim();

    const rawCover = ctx.html.selectText(li, 'img[property="schema:image"]@src', BASE_URL);
    const coverUrl = rawCover ? resolveUrlPath(rawCover, BASE_URL) : undefined;

    books.push({
      name,
      author: author || undefined,
      bookUrl,
      coverUrl,
    });
  }

  return books;
}

function queryEbooks(ctx, params) {
  const p = Math.max(1, Number(params.page || 1));
  const query = {
    page: p,
    "per-page": 24,
  };
  if (params.query) query.query = String(params.query).trim();
  if (params.sort) query.sort = String(params.sort).trim();
  if (params.tag) query["tags[]"] = String(params.tag).trim();

  const html = fetchPage(ctx, "/ebooks", query);
  return parseBookList(ctx, html);
}

function parseEbookRef(rawUrl) {
  const s = String(rawUrl || "").trim().replace(/#.*$/, "");
  if (!s) return null;

  let m = /standardebooks\.org(\/ebooks\/[^?#]+?)\/text\/([^?#]+)$/i.exec(s);
  if (m) {
    return {
      kind: "chapter",
      bookPath: m[1].replace(/\/+$/, ""),
      chapterSlug: m[2].replace(/^\/+|\/+$/g, ""),
    };
  }
  m = /standardebooks\.org(\/ebooks\/[^?#]+?)(?:\/text)?\/?$/i.exec(s);
  if (m) {
    const bookPath = m[1].replace(/\/+$/, "");
    // Ensure at least /ebooks/{author}/{title}
    if (bookPath.split("/").filter(Boolean).length >= 3) {
      return { kind: "item", bookPath };
    }
  }
  return null;
}

function parseDetailHtml(ctx, html, bookUrl) {
  const name = String(
    ctx.html.selectText(html, 'article.ebook h1[property="schema:name"]@text') ||
      ctx.html.selectText(html, "h1@text") ||
      ""
  ).trim();

  const authorNodes = ctx.html.selectList(html, 'article.ebook header a[property="schema:author"] span[property="schema:name"]');
  const authors = [];
  for (const node of authorNodes) {
    const a = stripTags(node);
    if (a && !authors.includes(a)) authors.push(a);
  }
  const author = authors.join(", ");

  const ogImg =
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html) ||
    /<meta[^>]+content="([^"]+)"[^>]+property="og:image"/i.exec(html);
  const coverUrl = ogImg
    ? resolveUrlPath(ogImg[1], BASE_URL)
    : resolveUrlPath(ctx.html.selectText(html, "article.ebook header img@src", BASE_URL), BASE_URL) || undefined;

  const tagNodes = ctx.html.selectList(html, "ul.tags li a");
  const tags = [];
  for (const node of tagNodes) {
    const t = stripTags(node);
    if (t && !tags.includes(t)) tags.push(t);
  }

  let wordCount;
  const wcMatch = /([\d,]+)\s+words\b/i.exec(html);
  if (wcMatch) {
    wordCount = `${wcMatch[1]} words`;
  }

  const descMatch = /<section\b[^>]*id="description"[^>]*>([\s\S]*?)<\/section>/i.exec(html);
  let descText = "";
  if (descMatch) {
    const cleanedDesc = descMatch[1]
      .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, "")
      .replace(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi, "")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "");
    descText = decodeHtmlEntities(cleanedDesc)
      .replace(ZERO_WIDTH_RE, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n\n");
  }

  const metaParts = [];
  if (wordCount) metaParts.push(`Length: ${wordCount}`);
  if (tags.length > 0) metaParts.push(`Subjects: ${tags.join(" / ")}`);
  if (descText) metaParts.push(`\n${descText}`);

  const cleanBookUrl = bookUrl.replace(/\/+$/, "");
  return {
    name: name || cleanBookUrl,
    author,
    bookUrl: cleanBookUrl,
    tocUrl: `${cleanBookUrl}/text`,
    coverUrl,
    intro: metaParts.join("\n") || undefined,
    kind: tags.slice(0, 6).join(", ") || undefined,
    wordCount,
  };
}

function parseTocHtml(html, bookUrl, skipFrontmatter) {
  const navMatch = /<nav\b[^>]*id="toc"[^>]*>([\s\S]*?)<\/nav>/i.exec(html);
  if (!navMatch) return [];
  const inner = navMatch[1];

  const chapters = [];
  const seen = new Set();
  const linkRe = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  const cleanBookUrl = bookUrl.replace(/\/text\/?$/i, "").replace(/\/+$/, "");

  while ((m = linkRe.exec(inner)) !== null) {
    const rawHref = decodeHtmlEntities(m[1]).trim().replace(/#.*$/, "");
    if (!rawHref || /honeypot/i.test(rawHref)) continue;

    const slug = rawHref.replace(/^text\//i, "").replace(/^\/+|\/+$/g, "");
    if (skipFrontmatter && FRONTMATTER_SLUGS.has(slug.toLowerCase())) {
      continue;
    }

    const title = stripTags(m[2]);
    if (!title) continue;

    const url = rawHref.startsWith("http")
      ? rawHref
      : rawHref.startsWith("/")
        ? `${BASE_URL}${rawHref}`
        : `${cleanBookUrl}/${rawHref}`;
    if (seen.has(url)) continue;
    seen.add(url);

    chapters.push({
      title,
      url,
    });
  }

  return chapters;
}

function formatChapterXhtml(html, chapterUrl, showImages) {
  // Never process <header> (which contains navigation and site honeypot link)
  const mainMatch =
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html) ||
    /<section\b[^>]*>([\s\S]*?)<\/section>/i.exec(html);
  let body = mainMatch ? mainMatch[1] : "";
  if (!body.trim()) return { title: "", content: "", rawHtml: "" };

  const titleMatch = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(body);
  const title = titleMatch ? stripTags(titleMatch[1]) : "";

  const baseDir = chapterUrl.replace(/\/[^/]*$/, "");
  body = body
    .replace(ZERO_WIDTH_RE, "")
    .replace(/<(?:script|style|nav)[^>]*>[\s\S]*?<\/(?:script|style|nav)>/gi, "")
    .replace(/<img\b([^>]*)>/gi, (_, attrs) => {
      if (!showImages) return "";
      const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const rawSrc = srcMatch ? decodeHtmlEntities(srcMatch[1] || srcMatch[2] || srcMatch[3] || "") : "";
      const resolved = resolveUrlPath(rawSrc, baseDir);
      if (!resolved) return "";
      const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const alt = escapeHtml(decodeHtmlEntities((altMatch && (altMatch[1] || altMatch[2])) || "Illustration"));
      return `<img src="${escapeHtml(resolved)}" alt="${alt}" />`;
    });

  let textWork = body;
  if (showImages) {
    textWork = textWork.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi, "\n[Illustration: $1]\n");
  }
  textWork = textWork
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|figcaption)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const lines = decodeHtmlEntities(textWork)
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^[\t \u00a0]+|[\t \u00a0]+$/g, ""))
    .filter(Boolean);

  return {
    title,
    content: lines.join("\n\n"),
    rawHtml: body.trim(),
  };
}

export default definePlugin({
  id: "standard-ebooks",
  name: "Standard Ebooks",
  version: "1.0.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "公版 · 英文名著",
  description:
    "Standard Ebooks 精校英文公版名著库：提供高质量排版与高清封面，支持主题分类、阅读难度/字数/人气排序筛选及原生语义化 XHTML 分章在线阅读",
  checkKeyword: "sherlock",
  rateLimit: "3/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "人气精选 (Popular)", id: "sort:popularity" },
    { title: "最新精校 (Newest)", id: "sort:newest" },
    { title: "科幻 (Science Fiction)", id: "tag:science-fiction" },
    { title: "奇幻 (Fantasy)", id: "tag:fantasy" },
    { title: "推理悬疑 (Mystery)", id: "tag:mystery" },
    { title: "冒险 (Adventure)", id: "tag:adventure" },
    { title: "恐怖 (Horror)", id: "tag:horror" },
    { title: "哲学 (Philosophy)", id: "tag:philosophy" },
    { title: "短篇集 (Shorts)", id: "tag:shorts" },
    { title: "易读分级 (Reading Ease)", id: "sort:reading-ease" },
  ],
  filters: [
    {
      key: "tag",
      label: "主题分类",
      type: "select",
      default: "",
      options: [
        { label: "全部主题", value: "" },
        { label: "Fiction (小说)", value: "fiction" },
        { label: "Science Fiction (科幻)", value: "science-fiction" },
        { label: "Fantasy (奇幻)", value: "fantasy" },
        { label: "Mystery (推理)", value: "mystery" },
        { label: "Adventure (冒险)", value: "adventure" },
        { label: "Horror (恐怖)", value: "horror" },
        { label: "Comedy (喜剧)", value: "comedy" },
        { label: "Drama (戏剧)", value: "drama" },
        { label: "Philosophy (哲学)", value: "philosophy" },
        { label: "Biography (传记)", value: "biography" },
        { label: "Shorts (短篇)", value: "shorts" },
      ],
    },
    {
      key: "sort",
      label: "排序",
      type: "sort",
      default: "popularity",
      canAscend: false,
      options: [
        { label: "人气最高", value: "popularity" },
        { label: "最新精校", value: "newest" },
        { label: "最易阅读", value: "reading-ease" },
        { label: "由短到长", value: "length" },
        { label: "作者字母序", value: "author-alpha" },
        { label: "相关度", value: "relevance" },
      ],
    },
  ],
  settings: [
    {
      label: "阅读偏好",
      type: "group",
      items: [
        {
          key: "skipFrontmatter",
          label: "目录跳过版权/扉页等前置信息",
          type: "switch",
          default: true,
        },
        {
          key: "showImages",
          label: "显示书中插图",
          type: "switch",
          default: true,
        },
      ],
    },
  ],
  resolveUrl(ctx, { url }) {
    const ref = parseEbookRef(url);
    if (!ref) return null;

    const bookUrl = `${BASE_URL}${ref.bookPath}`;
    let title;
    let author;
    let coverUrl;
    try {
      const html = fetchPage(ctx, bookUrl);
      const info = parseDetailHtml(ctx, html, bookUrl);
      title = info.name;
      author = info.author || undefined;
      coverUrl = info.coverUrl;
    } catch {
      // Optional metadata lookup
    }

    if (ref.kind === "chapter") {
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: `${bookUrl}/text`,
        chapterUrl: `${bookUrl}/text/${ref.chapterSlug}`,
        title,
        author,
        coverUrl,
      };
    }

    return {
      kind: "item",
      bookUrl,
      tocUrl: `${bookUrl}/text`,
      title,
      author,
      coverUrl,
    };
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];

    const popular = queryEbooks(ctx, { sort: "popularity", page: 1 }).slice(0, 8);
    if (popular.length > 0) {
      sections.push({
        id: "popular-banner",
        title: "经典人气榜",
        subtitle: "Most Popular Standard Ebooks",
        style: "banner",
        moreCategoryId: "sort:popularity",
        items: popular,
      });
    }

    const newest = queryEbooks(ctx, { sort: "newest", page: 1 }).slice(0, 12);
    if (newest.length > 0) {
      sections.push({
        id: "newest",
        title: "最新精校上架",
        subtitle: "Recently Released Editions",
        style: "scroller",
        moreCategoryId: "sort:newest",
        items: newest,
      });
    }

    const scifi = queryEbooks(ctx, { tag: "science-fiction", sort: "popularity", page: 1 }).slice(0, 12);
    if (scifi.length > 0) {
      sections.push({
        id: "scifi",
        title: "经典科幻",
        subtitle: "Science Fiction Classics",
        style: "scroller",
        moreCategoryId: "tag:science-fiction",
        items: scifi,
      });
    }

    const mystery = queryEbooks(ctx, { tag: "mystery", sort: "popularity", page: 1 }).slice(0, 10);
    if (mystery.length > 0) {
      sections.push({
        id: "mystery",
        title: "推理悬疑",
        subtitle: "Classic Mystery & Detective Fiction",
        style: "list",
        moreCategoryId: "tag:mystery",
        items: mystery,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const f = filters || {};
    const kw = String(keyword || "").trim();
    const rawSort = f.sort && typeof f.sort === "object" ? f.sort.value : f.sort;
    const sort = rawSort ? String(rawSort) : kw ? "relevance" : "popularity";
    return queryEbooks(ctx, {
      query: kw,
      tag: f.tag ? String(f.tag) : "",
      sort,
      page,
    });
  },
  explore(ctx, { categoryId, page }) {
    const cat = String(categoryId || "sort:popularity").trim();
    if (cat.startsWith("sort:")) {
      return queryEbooks(ctx, { sort: cat.slice(5), page });
    }
    if (cat.startsWith("tag:")) {
      return queryEbooks(ctx, { tag: cat.slice(4), sort: "popularity", page });
    }
    return queryEbooks(ctx, { sort: "popularity", page });
  },
  getBookInfo(ctx, { bookUrl }) {
    const ref = parseEbookRef(bookUrl);
    if (!ref) {
      throw new Error(`无法识别的 Standard Ebooks 书籍地址: ${bookUrl}`);
    }
    const cleanUrl = `${BASE_URL}${ref.bookPath}`;
    const html = fetchPage(ctx, cleanUrl);
    return parseDetailHtml(ctx, html, cleanUrl);
  },
  getToc(ctx, { tocUrl, book }) {
    const ref = parseEbookRef(tocUrl) || parseEbookRef(book && book.bookUrl);
    if (!ref) {
      throw new Error(`无法解析 Standard Ebooks 目录地址: ${tocUrl}`);
    }
    const bookUrl = `${BASE_URL}${ref.bookPath}`;
    const html = fetchPage(ctx, `${bookUrl}/text`);
    const skipFrontmatter = !(ctx.settings && ctx.settings.skipFrontmatter === false);
    const chapters = parseTocHtml(html, bookUrl, skipFrontmatter);
    if (chapters.length === 0 && skipFrontmatter) {
      return parseTocHtml(html, bookUrl, false);
    }
    return chapters;
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const ref = parseEbookRef(chapterUrl);
    if (!ref || ref.kind !== "chapter") {
      throw new Error(`无法识别的 Standard Ebooks 章节地址: ${chapterUrl}`);
    }
    const cleanUrl = `${BASE_URL}${ref.bookPath}/text/${ref.chapterSlug}`;
    const html = fetchPage(ctx, cleanUrl);
    const showImages = !(ctx.settings && ctx.settings.showImages === false);
    const formatted = formatChapterXhtml(html, cleanUrl, showImages);
    if (!formatted.content && !formatted.rawHtml) {
      throw new Error("未提取到 Standard Ebooks 章节正文");
    }

    return {
      title: formatted.title || (chapter && chapter.title) || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
});
