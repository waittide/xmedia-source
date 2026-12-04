/// <reference path="../types/plugin-sdk.d.ts" />

const DEFAULT_SITE_BASE = "https://www.esjzone.cc";
const ESJ_HOST_RE = /^https?:\/\/(?:www\.)?esjzone\.(?:cc|one|me|net)(?=\/|$)/i;

const STORAGE_COOKIE_KEY = "esj_ews_key";
const STORAGE_COOKIE_TOKEN = "esj_ews_token";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8,en;q=0.7",
  Referer: `${DEFAULT_SITE_BASE}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${DEFAULT_SITE_BASE}/`,
};

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2063\ufeff]/g;

function getSiteBase(ctx) {
  const raw = String((ctx && ctx.settings && ctx.settings.siteBase) || DEFAULT_SITE_BASE)
    .trim()
    .replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_SITE_BASE;
}

function normalizeEsjUrl(ctx, rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  const siteBase = getSiteBase(ctx);
  if (ESJ_HOST_RE.test(s)) {
    return s.replace(ESJ_HOST_RE, siteBase).replace(/#.*$/, "");
  }
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("/")) return `${siteBase}${s}`.replace(/#.*$/, "");
  return s.replace(/#.*$/, "");
}

function resolveMediaUrl(ctx, rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s || /\/assets\/img\/empty\.jpg/i.test(s) || /\/assets\/img\/nophoto\.png/i.test(s)) {
    return undefined;
  }
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return `https:${s}`;
  const siteBase = getSiteBase(ctx);
  if (s.startsWith("/")) return `${siteBase}${s}`;
  return `${siteBase}/${s}`;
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
    .replace(/&#160;/g, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatWordCount(raw) {
  const clean = String(raw || "").replace(/[^\d]/g, "");
  if (!clean) return undefined;
  const n = Number(clean);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, "")}万字`;
  }
  return `${Math.trunc(n)}字`;
}

function extractSetCookieValue(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const raw =
    headers["set-cookie"] ||
    headers["Set-Cookie"] ||
    headers["SET-COOKIE"] ||
    "";
  if (!raw) return "";
  const re = new RegExp(`(?:^|[,;\\s])${name}=([^;\\s,]+)`);
  const m = re.exec(String(raw));
  return m && m[1] !== "deleted" ? m[1].trim() : "";
}

function syncAuthCookiesToStorage(ctx, resp) {
  const siteBase = getSiteBase(ctx);
  let key =
    (resp && extractSetCookieValue(resp.headers, "ews_key")) ||
    String(ctx.cookies.get(siteBase, "ews_key") || "").trim();
  let token =
    (resp && extractSetCookieValue(resp.headers, "ews_token")) ||
    String(ctx.cookies.get(siteBase, "ews_token") || "").trim();

  if (key && key !== "deleted") {
    ctx.storage.set(STORAGE_COOKIE_KEY, key);
  }
  if (token && token !== "deleted") {
    ctx.storage.set(STORAGE_COOKIE_TOKEN, token);
  }
}

function getAuthCookieHeader(ctx) {
  const siteBase = getSiteBase(ctx);
  const key =
    String(ctx.cookies.get(siteBase, "ews_key") || "").trim() ||
    String(ctx.storage.get(STORAGE_COOKIE_KEY) || "").trim();
  const token =
    String(ctx.cookies.get(siteBase, "ews_token") || "").trim() ||
    String(ctx.storage.get(STORAGE_COOKIE_TOKEN) || "").trim();
  const parts = [];
  if (key && key !== "deleted") parts.push(`ews_key=${key}`);
  if (token && token !== "deleted") parts.push(`ews_token=${token}`);
  if (ctx && ctx.settings && ctx.settings.autoConfirmR18 !== false) {
    parts.push("ticrf=1");
  }
  return parts.join("; ");
}

function hasStoredAuthCookies(ctx) {
  const siteBase = getSiteBase(ctx);
  const key =
    String(ctx.cookies.get(siteBase, "ews_key") || "").trim() ||
    String(ctx.storage.get(STORAGE_COOKIE_KEY) || "").trim();
  const token =
    String(ctx.cookies.get(siteBase, "ews_token") || "").trim() ||
    String(ctx.storage.get(STORAGE_COOKIE_TOKEN) || "").trim();
  return Boolean(key && token && key !== "deleted" && token !== "deleted");
}

function clearAuthState(ctx) {
  ctx.storage.remove(STORAGE_COOKIE_KEY);
  ctx.storage.remove(STORAGE_COOKIE_TOKEN);
  ctx.cookies.clear();
}

function buildHeaders(ctx, extra) {
  const siteBase = getSiteBase(ctx);
  const headers = {
    ...DEFAULT_HEADERS,
    Referer: `${siteBase}/`,
    ...(extra || {}),
  };
  const cookieHeader = getAuthCookieHeader(ctx);
  if (cookieHeader && !headers.Cookie) {
    headers.Cookie = cookieHeader;
  }
  return headers;
}

function fetchHtml(ctx, urlOrPath, extraHeaders) {
  const url = /^https?:\/\//i.test(urlOrPath)
    ? normalizeEsjUrl(ctx, urlOrPath)
    : `${getSiteBase(ctx)}${urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`}`;
  const resp = ctx.http.get(url, {
    headers: buildHeaders(ctx, extraHeaders),
  });
  if (!resp.ok) {
    throw new Error(`ESJ Zone 请求失败 (HTTP ${resp.status})`);
  }
  return { resp, html: String(resp.text || "") };
}

function fetchJinJingAuthToken(ctx, pagePath) {
  const siteBase = getSiteBase(ctx);
  const path = pagePath || "/my/login";
  const url = `${siteBase}${path.startsWith("/") ? path : `/${path}`}`;
  const resp = ctx.http.post(url, {
    form: { plxf: "getAuthToken" },
    headers: buildHeaders(ctx, {
      Accept: "text/javascript, text/html, application/xml, text/xml, */*",
      Referer: url,
      Origin: siteBase,
    }),
  });
  const text = String(resp.text || "");
  const m = /<JinJing>([\s\S]*?)<\/JinJing>/i.exec(text);
  const token = m ? m[1].trim() : "";
  if (!token) {
    throw new Error(`获取 ESJ Zone 认证令牌失败 (HTTP ${resp.status})`);
  }
  return token;
}

function parseProfileFromHtml(ctx, html) {
  const siteBase = getSiteBase(ctx);
  if (!/\/my\/logout/i.test(html)) {
    return { loggedIn: false, message: "未登录" };
  }

  let nickname = String(ctx.html.selectText(html, 'input[name="nickname"]@value') || "").trim();
  if (!nickname) {
    nickname = String(ctx.html.selectText(html, ".member-info h4@text") || "").trim();
  }
  if (!nickname) {
    nickname = String(ctx.html.selectText(html, "h6.user-name@text") || "").trim();
  }
  if (!nickname) {
    return { loggedIn: false, message: "未登录" };
  }

  const email = String(ctx.html.selectText(html, "input#reg-email@value") || "").trim();
  const rawExp = String(ctx.html.selectText(html, ".text-exp@text") || "").trim();
  const expMatch = /(\d[\d,]*\s*EXP)/i.exec(rawExp);
  const exp = expMatch ? expMatch[1].replace(/\s+/g, " ") : "";
  const avatarUrl = resolveMediaUrl(
    ctx,
    ctx.html.selectText(html, ".member-info img.avatar-photo@src", siteBase)
  );

  let levelText = "";
  const infoSpans = ctx.html.selectList(html, ".member-info span");
  for (const span of infoSpans) {
    const t = stripTags(span);
    if (/(?:Lv\d+|級)/i.test(t)) {
      levelText = t;
      break;
    }
  }

  const labelParts = [levelText, exp].filter(Boolean);
  return {
    loggedIn: true,
    userId: email || nickname,
    nickname,
    avatarUrl,
    vipLabel: labelParts.join(" · ") || undefined,
  };
}

function parseBootpagTotal(html) {
  const m = /bootpag\s*\(\s*\{[\s\S]*?\btotal\s*:\s*(\d+)/i.exec(String(html || ""));
  return m ? Number(m[1]) : 0;
}

/**
 * @param {import("../types/plugin-sdk.d.ts").PluginContext} ctx
 * @param {string} html
 * @param {number} requestedPage
 * @returns {import("../types/plugin-sdk.d.ts").BookSearchItem[]}
 */
function parseBookCardList(ctx, html, requestedPage) {
  const totalPages = parseBootpagTotal(html);
  if (totalPages > 0 && requestedPage > totalPages) {
    return [];
  }

  const siteBase = getSiteBase(ctx);
  const cards = ctx.html.selectList(html, "div.card.mb-30");
  const books = [];
  const seen = new Set();

  for (const card of cards) {
    const rawHref = ctx.html.selectText(card, "h5.card-title a@href", siteBase);
    const bookUrl = normalizeEsjUrl(ctx, rawHref);
    if (!bookUrl || !/\/detail\/\d+\.html$/i.test(bookUrl) || seen.has(bookUrl)) {
      continue;
    }
    seen.add(bookUrl);

    const name = String(
      ctx.html.selectText(card, "h5.card-title a@text") ||
        ctx.html.selectText(card, "div.card@title") ||
        ""
    ).trim();
    if (!name) continue;

    const rawCover =
      ctx.html.selectText(card, ".lazyload@data-src", siteBase) ||
      ctx.html.selectText(card, "a.card-img-tiles img@src", siteBase);
    const coverUrl = resolveMediaUrl(ctx, rawCover);

    const epLinkText = String(ctx.html.selectText(card, ".card-ep a@text") || "").trim();
    const epPlainText = String(ctx.html.selectText(card, ".card-ep@text") || "").trim();
    const lastChapter = epLinkText || undefined;
    const author = !epLinkText && epPlainText ? epPlainText : undefined;

    const wordMatch = /icon-file-text[^>]*><\/i>\s*([0-9,]+)/i.exec(card);
    const viewMatch = /icon-eye[^>]*><\/i>\s*([0-9,]+)/i.exec(card);
    const favMatch = /icon-heart[^>]*><\/i>\s*([0-9,]+)/i.exec(card);
    const chMatch = /icon-feather[^>]*><\/i>\s*([0-9,]+)/i.exec(card);
    const wordCount = wordMatch ? formatWordCount(wordMatch[1]) : undefined;

    const stats = [];
    if (viewMatch) stats.push(`${viewMatch[1]} 觀看`);
    if (favMatch) stats.push(`${favMatch[1]} 收藏`);
    if (chMatch) stats.push(`${chMatch[1]} 章節`);

    books.push({
      name,
      author,
      bookUrl,
      coverUrl,
      lastChapter,
      wordCount,
      intro: stats.length > 0 ? stats.join(" · ") : undefined,
    });
  }

  return books;
}

function queryListPage(ctx, categoryCode, sortCode, page) {
  const cat = String(categoryCode == null ? "0" : categoryCode).trim();
  const sort = String(sortCode || "1").trim();
  const p = Math.max(1, Number(page || 1));
  const path = p <= 1 ? `/list-${cat}${sort}/` : `/list-${cat}${sort}/${p}.html`;
  const { html } = fetchHtml(ctx, path);
  return parseBookCardList(ctx, html, p);
}

function querySearchPage(ctx, keyword, categoryCode, sortCode, page) {
  const kw = String(keyword || "").trim();
  const p = Math.max(1, Number(page || 1));
  if (!kw) {
    return queryListPage(ctx, categoryCode || "0", sortCode || "1", p);
  }
  const cat = String(categoryCode == null ? "" : categoryCode).trim();
  const sort = String(sortCode || "1").trim();
  const prefix = cat !== "" ? `tags-${cat}${sort}` : sort !== "1" ? `tags-${sort}` : "tags";
  const encodedKw = encodeURIComponent(kw);
  const path = p <= 1 ? `/${prefix}/${encodedKw}/` : `/${prefix}/${encodedKw}/${p}.html`;
  const { html } = fetchHtml(ctx, path);
  return parseBookCardList(ctx, html, p);
}

function queryFavorites(ctx, page) {
  const p = Math.max(1, Number(page || 1));
  if (p > 1) return [];
  const { html } = fetchHtml(ctx, "/my/favorite");
  if (!/\/my\/logout/i.test(html)) {
    throw new Error("查看我的收藏需先登录 ESJ Zone 账号");
  }

  const siteBase = getSiteBase(ctx);
  const rows = ctx.html.selectList(html, "table.table tbody tr");
  const books = [];
  const seen = new Set();

  for (const row of rows) {
    const rawHref = ctx.html.selectText(row, "h5.product-title a@href", siteBase);
    const bookUrl = normalizeEsjUrl(ctx, rawHref);
    if (!bookUrl || seen.has(bookUrl)) continue;
    seen.add(bookUrl);

    const name = String(ctx.html.selectText(row, "h5.product-title a@text") || "").trim();
    if (!name) continue;

    const latest = String(ctx.html.selectText(row, ".book-ep a@text") || "").trim() || undefined;
    const updateLine = String(ctx.html.selectText(row, ".book-update@text") || "").trim() || undefined;
    const coverUrl = resolveMediaUrl(
      ctx,
      ctx.html.selectText(row, "img@src", siteBase) ||
        ctx.html.selectText(row, ".lazyload@data-src", siteBase)
    );

    books.push({
      name,
      bookUrl,
      coverUrl,
      lastChapter: latest,
      intro: updateLine,
    });
  }

  return books;
}

function queryExploreCategory(ctx, categoryId, page) {
  const cat = String(categoryId || "list:0:1").trim();
  if (cat === "favorites") {
    return queryFavorites(ctx, page);
  }
  const m = /^list:(\d):(\d)$/.exec(cat);
  if (m) {
    return queryListPage(ctx, m[1], m[2], page);
  }
  if (cat.startsWith("tag:")) {
    return querySearchPage(ctx, cat.slice(4), "0", "1", page);
  }
  return queryListPage(ctx, "0", "1", page);
}

function extractDetailInfo(ctx, html, bookUrl) {
  const siteBase = getSiteBase(ctx);
  const name = String(
    ctx.html.selectText(html, "div.book-detail h2@text") ||
      ctx.html.selectText(html, "h2.text-normal@text") ||
      ""
  ).trim();
  const coverUrl = resolveMediaUrl(
    ctx,
    ctx.html.selectText(html, "div.product-gallery img@src", siteBase)
  );

  const infoItems = ctx.html.selectList(html, "ul.book-detail li");
  let category = "";
  let author = "";
  let updateDate = "";
  const extraMeta = [];

  for (const li of infoItems) {
    const text = stripTags(li);
    if (!text) continue;
    if (/^類型\s*[:：]/.test(text)) {
      category = text.replace(/^類型\s*[:：]\s*/, "").trim();
    } else if (/^作者\s*[:：]/.test(text)) {
      author = text.replace(/^作者\s*[:：]\s*/, "").trim();
    } else if (/^更新日期\s*[:：]/.test(text)) {
      updateDate = text.replace(/^更新日期\s*[:：]\s*/, "").trim();
    } else if (/[:：]/.test(text)) {
      extraMeta.push(text);
    }
  }

  const views = String(ctx.html.selectText(html, "#vtimes@text") || "").trim();
  const favs = String(ctx.html.selectText(html, "#favorite@text") || "").trim();
  const rawWords = String(ctx.html.selectText(html, "#txt@text") || "").trim();
  const wordCount = formatWordCount(rawWords);

  const tagNodes = ctx.html.selectList(html, "section.widget-tags a.tag");
  const tags = [];
  for (const node of tagNodes) {
    const t = stripTags(node);
    if (t && !tags.includes(t)) tags.push(t);
  }

  const descHtml = String(ctx.html.selectText(html, "div.description@html") || "");
  const descLines = decodeHtmlEntities(
    descHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const introParts = [];
  if (category) introParts.push(`類型：${category}`);
  if (updateDate) introParts.push(`更新日期：${updateDate}`);
  for (const m of extraMeta) introParts.push(m);
  const stats = [];
  if (wordCount) stats.push(wordCount);
  if (views) stats.push(`${views} 觀看`);
  if (favs) stats.push(`${favs} 收藏`);
  if (stats.length > 0) introParts.push(`數據：${stats.join(" · ")}`);
  if (tags.length > 0) introParts.push(`標籤：${tags.join(" / ")}`);
  if (descLines.length > 0) introParts.push(`\n${descLines.join("\n")}`);

  const kindParts = [category, ...tags.slice(0, 6)].filter(Boolean);
  const chapters = parseTocFromHtml(ctx, html);
  let lastChapter;
  for (let i = chapters.length - 1; i >= 0; i--) {
    if (!chapters[i].isVolume && chapters[i].title) {
      lastChapter = chapters[i].title;
      break;
    }
  }

  const normalizedBookUrl = normalizeEsjUrl(ctx, bookUrl);
  return {
    name: name || normalizedBookUrl,
    author,
    bookUrl: normalizedBookUrl,
    tocUrl: normalizedBookUrl,
    coverUrl,
    intro: introParts.join("\n") || undefined,
    kind: kindParts.join(", ") || undefined,
    lastChapter,
    wordCount,
  };
}

function extractInnerHtmlById(html, idAttr) {
  const markerRe = new RegExp(`<div\\b[^>]*\\bid\\s*=\\s*["']${idAttr}["'][^>]*>`, "i");
  const openMatch = markerRe.exec(html);
  if (!openMatch) return "";
  const start = openMatch.index + openMatch[0].length;
  const tagRe = /<(\/?)div\b/gi;
  tagRe.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[1] === "/") {
      depth -= 1;
      if (depth === 0) {
        return html.slice(start, m.index);
      }
    } else {
      depth += 1;
    }
  }
  return html.slice(start);
}

/**
 * @param {import("../types/plugin-sdk.d.ts").PluginContext} ctx
 * @param {string} html
 * @returns {import("../types/plugin-sdk.d.ts").BookChapterItem[]}
 */
function parseTocFromHtml(ctx, html) {
  const inner =
    extractInnerHtmlById(html, "chapterList") ||
    String(ctx.html.selectText(html, "#chapterList@html") || "");
  if (!inner.trim()) return [];

  const chapters = [];
  const tokenRe =
    /<p\b[^>]*class\s*=\s*["'][^"']*\bnon\b[^"']*["'][^>]*>[\s\S]*?<\/p>|<summary\b[^>]*>[\s\S]*?<\/summary>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

  let m;
  let lastUrl = "";
  while ((m = tokenRe.exec(inner)) !== null) {
    const full = m[0];
    if (/^<p\b/i.test(full) || /^<summary\b/i.test(full)) {
      const volTitle = stripTags(full);
      if (volTitle) {
        chapters.push({
          title: volTitle,
          url: "",
          isVolume: true,
        });
      }
      continue;
    }

    const attrs = m[1] || "";
    const body = m[2] || "";
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const rawHref = hrefMatch ? decodeHtmlEntities(hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || "").trim() : "";
    if (!rawHref || /^javascript:/i.test(rawHref) || rawHref === "#") continue;

    const dataTitleMatch = /\bdata-title\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    let title = dataTitleMatch
      ? decodeHtmlEntities(dataTitleMatch[1] || dataTitleMatch[2] || "").replace(ZERO_WIDTH_RE, "").trim()
      : "";
    if (!title) {
      title = stripTags(body);
    }
    if (!title) continue;

    const isEsjLink = ESJ_HOST_RE.test(rawHref) || rawHref.startsWith("/");
    const url = normalizeEsjUrl(ctx, rawHref);
    if (!url || url === lastUrl) continue;
    lastUrl = url;

    if (!isEsjLink) {
      title = `[外鏈] ${title}`;
    }

    chapters.push({
      title,
      url,
    });
  }

  return chapters;
}

function formatChapterHtml(ctx, rawBodyHtml, showImages) {
  let html = String(rawBodyHtml || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/<(?:script|style|iframe|ins)[^>]*>[\s\S]*?<\/(?:script|style|iframe|ins)>/gi, "");

  html = html.replace(/<img\b([^>]*)>/gi, (_, attrs) => {
    if (!showImages) return "";
    const srcMatch =
      /\b(?:data-src|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const rawSrc = srcMatch ? decodeHtmlEntities(srcMatch[1] || srcMatch[2] || srcMatch[3] || "") : "";
    const resolved = resolveMediaUrl(ctx, rawSrc);
    if (!resolved) return "";
    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const alt = escapeHtml(decodeHtmlEntities((altMatch && (altMatch[1] || altMatch[2])) || "章節插圖"));
    return `<img src="${escapeHtml(resolved)}" alt="${alt}" />`;
  });

  // Remove empty spacer paragraphs like <p><br></p> and clean excessive inline font styles
  let cleanHtml = html
    .replace(/<p[^>]*>\s*(?:<span[^>]*>\s*)?(?:<br\s*\/?>|&nbsp;|\s)*(?:<\/span>\s*)?<\/p>/gi, "")
    .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .trim();

  let textWork = cleanHtml;
  if (showImages) {
    textWork = textWork.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi, "\n[插圖: $1]\n");
  }
  textWork = textWork
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|figure|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const lines = decodeHtmlEntities(textWork)
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[\t \u00a0\u3000]+|[\t \u00a0\u3000]+$/g, ""))
    .filter((line) => line.length > 0);

  if (!cleanHtml && lines.length > 0) {
    cleanHtml = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n");
  }

  return {
    content: lines.join("\n\n"),
    rawHtml: cleanHtml,
  };
}

export default definePlugin({
  id: "esjzone",
  name: "ESJ Zone",
  version: "1.1.0",
  domain: "book",
  baseUrl: DEFAULT_SITE_BASE,
  group: "轻小说 · 社区",
  description:
    "ESJ Zone 轻小说站（esjzone.cc / one / me）：支持分类与 8 维排序筛选、关键词与标签搜索、多栏发现首页、账号密码（JinJing 令牌）与 Cookie 登录、个人收藏书架、多级分卷/折叠目录解析及正文清洗",
  checkKeyword: "轉生",
  rateLimit: "4/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "最新更新（全部）", id: "list:0:1" },
    { title: "最新上架", id: "list:0:2" },
    { title: "最高評分", id: "list:0:3" },
    { title: "最多觀看", id: "list:0:4" },
    { title: "最多收藏", id: "list:0:7" },
    { title: "最多字數", id: "list:0:8" },
    { title: "日輕 · 最新更新", id: "list:1:1" },
    { title: "原創 · 最新更新", id: "list:2:1" },
    { title: "韓輕 · 最新更新", id: "list:3:1" },
    { title: "R18 標籤", id: "tag:R18" },
    { title: "異世界標籤", id: "tag:異世界" },
    { title: "我的收藏（需登入）", id: "favorites" },
  ],
  filters: [
    {
      key: "category",
      label: "分類",
      type: "select",
      default: "0",
      options: [
        { label: "全部", value: "0" },
        { label: "日輕", value: "1" },
        { label: "原創", value: "2" },
        { label: "韓輕", value: "3" },
      ],
    },
    {
      key: "sort",
      label: "排序",
      type: "sort",
      default: "1",
      canAscend: false,
      options: [
        { label: "最新更新", value: "1" },
        { label: "最新上架", value: "2" },
        { label: "最高評分", value: "3" },
        { label: "最多觀看", value: "4" },
        { label: "最多文章", value: "5" },
        { label: "最多討論", value: "6" },
        { label: "最多收藏", value: "7" },
        { label: "最多字數", value: "8" },
      ],
    },
  ],
  settings: [
    {
      label: "閱讀偏好",
      type: "group",
      items: [
        {
          key: "showImages",
          label: "顯示章節插圖",
          type: "switch",
          default: true,
        },
        {
          key: "autoConfirmR18",
          label: "自動附帶成人內容確認標記",
          type: "switch",
          default: true,
          description: "請求時附帶 ticrf 確認 Cookie，減少 R18 作品頁提示干擾。",
        },
      ],
    },
    {
      label: "站點線路",
      type: "group",
      footer: "若主站無法連線，可切換至備用鏡像域名；日輕/韓輕列表可見性亦取決於當前出口地區。",
      items: [
        {
          key: "siteBase",
          label: "ESJ Zone 域名",
          type: "select",
          default: DEFAULT_SITE_BASE,
          options: [
            { label: "主站 (www.esjzone.cc)", value: "https://www.esjzone.cc" },
            { label: "備用站 (www.esjzone.one)", value: "https://www.esjzone.one" },
            { label: "備用站 (www.esjzone.me)", value: "https://www.esjzone.me" },
          ],
        },
      ],
    },
  ],
  auth: {
    description:
      "使用 ESJ Zone 註冊郵箱與密碼登入，或貼上瀏覽器中的 ews_key / ews_token Cookie，登入後可存取個人收藏書架與會員限定內容。",
    cookieHint: "ews_key=...; ews_token=...",
    refreshes: ["home", "explore", "search", "detail", "toc", "content"],
    password: {
      login(ctx, { username, password }) {
        const email = String(username || "").trim();
        const pwd = String(password || "");
        if (!email || !pwd) {
          throw new Error("請輸入註冊郵箱與密碼");
        }

        const siteBase = getSiteBase(ctx);
        const authToken = fetchJinJingAuthToken(ctx, "/my/login");
        const resp = ctx.http.post(`${siteBase}/inc/mem_login.php`, {
          form: {
            email,
            pwd,
            remember_me: "on",
          },
          headers: buildHeaders(ctx, {
            authorization: authToken,
            Referer: `${siteBase}/my/login`,
            Origin: siteBase,
            Accept: "application/json, text/javascript, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest",
          }),
        });

        let body = null;
        try {
          body = resp.json();
        } catch {
          body = null;
        }

        if (!resp.ok || !body || Number(body.status) !== 200) {
          const msg =
            (body && body.msg && stripTags(body.msg)) ||
            `ESJ Zone 登入失敗 (HTTP ${resp.status})`;
          throw new Error(msg);
        }

        syncAuthCookiesToStorage(ctx, resp);
        const { html } = fetchHtml(ctx, "/my/profile.html");
        const profile = parseProfileFromHtml(ctx, html);
        if (!profile.loggedIn) {
          throw new Error("登入回應成功但未能驗證會話狀態，請稍後重試");
        }
        return {
          ok: true,
          profile,
        };
      },
    },
    cookie: {
      hint: "ews_key=...; ews_token=...",
      login(ctx, { cookie }) {
        const raw = String(cookie || "").trim();
        if (!raw) {
          throw new Error("請輸入有效的 ESJ Zone Cookie");
        }
        const siteBase = getSiteBase(ctx);
        for (const part of raw.split(/;\s*/)) {
          const eq = part.indexOf("=");
          if (eq <= 0) continue;
          const k = part.slice(0, eq).trim();
          const v = part.slice(eq + 1).trim();
          if (!k || !v) continue;
          ctx.cookies.set(siteBase, `${k}=${v}`);
          if (k === "ews_key") ctx.storage.set(STORAGE_COOKIE_KEY, v);
          if (k === "ews_token") ctx.storage.set(STORAGE_COOKIE_TOKEN, v);
        }
        const { html } = fetchHtml(ctx, "/my/profile.html");
        const profile = parseProfileFromHtml(ctx, html);
        if (!profile.loggedIn) {
          clearAuthState(ctx);
          throw new Error("Cookie 無效或已過期，請確認包含 ews_key 與 ews_token");
        }
        return { ok: true, profile };
      },
    },
    getProfile(ctx) {
      if (!hasStoredAuthCookies(ctx)) {
        return { loggedIn: false, message: "未登入" };
      }
      try {
        const { html } = fetchHtml(ctx, "/my/profile.html");
        const profile = parseProfileFromHtml(ctx, html);
        if (!profile.loggedIn) {
          clearAuthState(ctx);
        }
        return profile;
      } catch (e) {
        return {
          loggedIn: false,
          message: e instanceof Error ? e.message : "取得帳號資訊失敗",
        };
      }
    },
    logout(ctx) {
      try {
        fetchHtml(ctx, "/my/logout");
      } catch {
        // Best-effort remote logout
      }
      clearAuthState(ctx);
      return { ok: true };
    },
  },
  resolveUrl(ctx, { url }) {
    const raw = String(url || "").trim();
    if (!raw || !ESJ_HOST_RE.test(raw)) return null;

    const normalized = normalizeEsjUrl(ctx, raw);
    const chMatch = /\/forum\/(\d+)\/(\d+)\.html$/i.exec(normalized);
    if (chMatch) {
      const bookId = chMatch[1];
      const bookUrl = `${getSiteBase(ctx)}/detail/${bookId}.html`;
      let title;
      let author;
      let coverUrl;
      try {
        const { html } = fetchHtml(ctx, bookUrl);
        const info = extractDetailInfo(ctx, html, bookUrl);
        title = info.name;
        author = info.author || undefined;
        coverUrl = info.coverUrl;
      } catch {
        // Fallback without metadata
      }
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: bookUrl,
        chapterUrl: normalized,
        title,
        author,
        coverUrl,
      };
    }

    const detailMatch = /\/detail\/(\d+)\.html$/i.exec(normalized);
    if (detailMatch) {
      const { html } = fetchHtml(ctx, normalized);
      const info = extractDetailInfo(ctx, html, normalized);
      return {
        kind: "item",
        bookUrl: info.bookUrl,
        tocUrl: info.tocUrl,
        title: info.name,
        author: info.author || undefined,
        coverUrl: info.coverUrl,
      };
    }

    return null;
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];

    if (hasStoredAuthCookies(ctx)) {
      try {
        const favs = queryFavorites(ctx, 1).slice(0, 12);
        if (favs.length > 0) {
          sections.push({
            id: "my-favorites",
            title: "我的收藏",
            subtitle: "帳號書架最近更新",
            style: "scroller",
            moreCategoryId: "favorites",
            items: favs,
          });
        }
      } catch {
        // Non-fatal on home
      }
    }

    const latest = queryListPage(ctx, "0", "1", 1).slice(0, 8);
    if (latest.length > 0) {
      sections.push({
        id: "latest-banner",
        title: "最新更新",
        subtitle: "ESJ Zone 近期更新輕小說",
        style: "banner",
        moreCategoryId: "list:0:1",
        items: latest,
      });
    }

    const mostViewed = queryListPage(ctx, "0", "4", 1).slice(0, 12);
    if (mostViewed.length > 0) {
      sections.push({
        id: "most-viewed",
        title: "人氣熱門",
        subtitle: "站內最多觀看作品",
        style: "scroller",
        moreCategoryId: "list:0:4",
        items: mostViewed,
      });
    }

    const mostFav = queryListPage(ctx, "0", "7", 1).slice(0, 12);
    if (mostFav.length > 0) {
      sections.push({
        id: "most-favored",
        title: "收藏精選",
        subtitle: "讀者收藏數最高作品",
        style: "scroller",
        moreCategoryId: "list:0:7",
        items: mostFav,
      });
    }

    const newest = queryListPage(ctx, "0", "2", 1).slice(0, 10);
    if (newest.length > 0) {
      sections.push({
        id: "newest-added",
        title: "最新上架",
        subtitle: "近期新開坑作品",
        style: "list",
        moreCategoryId: "list:0:2",
        items: newest,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const f = filters || {};
    const category = f.category != null ? String(f.category) : "0";
    const rawSort = f.sort && typeof f.sort === "object" ? f.sort.value : f.sort;
    const sort = rawSort != null && String(rawSort).trim() !== "" ? String(rawSort) : "1";
    return querySearchPage(ctx, keyword, category, sort, page);
  },
  explore(ctx, { categoryId, page }) {
    return queryExploreCategory(ctx, categoryId, page);
  },
  getBookInfo(ctx, { bookUrl }) {
    const normalized = normalizeEsjUrl(ctx, bookUrl);
    const { html } = fetchHtml(ctx, normalized);
    return extractDetailInfo(ctx, html, normalized);
  },
  getToc(ctx, { tocUrl, book }) {
    const targetUrl = normalizeEsjUrl(ctx, tocUrl || (book && book.bookUrl) || "");
    if (!targetUrl) {
      throw new Error("缺少書籍目錄地址");
    }
    const { html } = fetchHtml(ctx, targetUrl);
    return parseTocFromHtml(ctx, html);
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const rawUrl = String(chapterUrl || "").trim();
    if (!rawUrl) {
      throw new Error("缺少章節連結");
    }
    if (!ESJ_HOST_RE.test(rawUrl) && !rawUrl.startsWith("/")) {
      throw new Error(`此章節指向外部網站，暫不支援站內直接解析：${rawUrl}`);
    }

    const normalized = normalizeEsjUrl(ctx, rawUrl);
    const { html } = fetchHtml(ctx, normalized);
    const bodyHtml = String(ctx.html.selectText(html, "div.forum-content@html") || "").trim();

    if (!bodyHtml) {
      if (/name\s*=\s*["']pwd["']|請輸入密碼|加密文章/i.test(html)) {
        throw new Error("本章節已設定閱讀密碼，暫無法直接解鎖閱讀");
      }
      if (/請先登入|會員限定|btn-memfirst|\/my\/login/i.test(html) && !/\/my\/logout/i.test(html)) {
        throw new Error("本章節需要登入 ESJ Zone 帳號後方可閱讀，請先在書源「登入與設定」中登入");
      }
      throw new Error("未取得章節正文，該章節可能已被刪除或需要特殊權限");
    }

    const showImages = !(ctx.settings && ctx.settings.showImages === false);
    const formatted = formatChapterHtml(ctx, bodyHtml, showImages);
    if (!formatted.content && !formatted.rawHtml) {
      throw new Error("章節正文內容為空");
    }

    const pageTitle = String(
      ctx.html.selectText(html, "h2@text") || (chapter && chapter.title) || ""
    )
      .replace(/^\[外鏈\]\s*/, "")
      .trim();

    return {
      title: pageTitle || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
  getComments(ctx, { detailUrl, bookUrl, chapterUrl, page }) {
    const rawUrl = String(chapterUrl || detailUrl || bookUrl || "").trim();
    if (!rawUrl || (!ESJ_HOST_RE.test(rawUrl) && !rawUrl.startsWith("/"))) {
      return { items: [], total: 0, hasMore: false };
    }
    const pn = Math.max(1, Number(page || 1));
    if (pn > 1) return { items: [], hasMore: false };
    const normalized = normalizeEsjUrl(ctx, rawUrl);
    const { html } = fetchHtml(ctx, normalized);
    const blocks = ctx.html.selectList(html, "section.comments .comment, .comment-list .comment, div.comment");
    const items = [];
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const content = String(
        ctx.html.selectText(block, ".comment-text@text || .comment-body p@text || .comment-content@text") || ""
      ).trim();
      if (!content) continue;
      const author =
        String(
          ctx.html.selectText(block, ".comment-author-name@text || .comment-meta a@text || h4@text") || ""
        ).trim() || "ESJ 讀者";
      const avatarRaw = String(ctx.html.selectText(block, "img@src") || "").trim();
      const createdAt =
        String(ctx.html.selectText(block, ".comment-meta span@text || time@text || .comment-date@text") || "").trim() ||
        undefined;
      items.push({
        id: `esj-${i}`,
        author,
        avatarUrl: avatarRaw ? normalizeEsjUrl(ctx, avatarRaw) : undefined,
        content,
        createdAt,
        likes: 0,
        replyCount: 0,
      });
    }
    return {
      items,
      total: items.length,
      hasMore: false,
    };
  },
});
