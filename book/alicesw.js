/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://www.alicesw.com";
const API_BASE = `${BASE_URL}/api/v1`;
const PAGE_SIZE = 20;

const STORAGE_ACCESS = "alicesw_access_token";
const STORAGE_REFRESH = "alicesw_refresh_token";
const STORAGE_SETTINGS_SIG = "alicesw_settings_sig";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: `${BASE_URL}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${BASE_URL}/`,
};

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2063\ufeff]/g;
const HTML_BLOCK_START_RE =
  /^[ \t\r\n\f\u200b-\u200d\u2063\ufeff]*<(?:p|div|blockquote|ul|ol|h[1-6]|pre|figure|hr)[ \t\r\n\f/>]/i;
const JWT_FORMAT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function resolveMediaUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("/")) return `${BASE_URL}${s}`;
  return `${BASE_URL}/${s}`;
}

function formatWordCount(words) {
  const n = Number(words || 0);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, "")}万字`;
  }
  return `${Math.trunc(n)}字`;
}

function formatDate(isoStr) {
  const s = String(isoStr || "").trim();
  if (!s) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m) return m[1];
  const ts = Date.parse(s);
  if (Number.isNaN(ts)) return undefined;
  const d = new Date(ts + 8 * 3600 * 1000);
  const pad = (x) => (x < 10 ? "0" : "") + x;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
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

function parseTokenInput(raw) {
  const input = String(raw || "").trim();
  if (!input) return { accessToken: "", refreshToken: "" };

  if (input.startsWith("{")) {
    try {
      const obj = JSON.parse(input);
      if (obj && typeof obj === "object") {
        const inner =
          (obj.tokens && typeof obj.tokens === "object" && obj.tokens) ||
          (obj.data && obj.data.tokens && typeof obj.data.tokens === "object" && obj.data.tokens) ||
          (obj.data && typeof obj.data === "object" && obj.data) ||
          (obj.state && typeof obj.state === "object" && obj.state) ||
          obj;
        const access = String(
          inner.access_token || inner.accessToken || inner.token || obj.access_token || obj.token || ""
        )
          .replace(/^Bearer\s+/i, "")
          .trim();
        const refresh = String(
          inner.refresh_token || inner.refreshToken || obj.refresh_token || obj.refreshToken || ""
        ).trim();
        return { accessToken: access, refreshToken: refresh };
      }
    } catch {
      // Fall through to key=value or raw token parsing
    }
  }

  if (/(?:^|[;&,\s])(?:access_token|refresh_token|accessToken|refreshToken|token)\s*=/.test(input)) {
    let accessToken = "";
    let refreshToken = "";
    const parts = input.split(/[;&\r\n,]+/);
    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim();
      let v = part.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      try {
        v = decodeURIComponent(v);
      } catch {
        // Keep raw value if not URI-encoded
      }
      if (k === "access_token" || k === "accessToken" || k === "token") {
        accessToken = v.replace(/^Bearer\s+/i, "").trim();
      } else if (k === "refresh_token" || k === "refreshToken") {
        refreshToken = v.trim();
      }
    }
    if (accessToken || refreshToken) {
      return { accessToken, refreshToken };
    }
  }

  const stripped = input.replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "").trim();
  if (JWT_FORMAT_RE.test(stripped)) {
    return { accessToken: stripped, refreshToken: "" };
  }
  return { accessToken: "", refreshToken: stripped };
}

function saveTokens(ctx, accessToken, refreshToken) {
  const access = String(accessToken || "").trim();
  const refresh = String(refreshToken || "").trim();
  if (access) {
    ctx.storage.set(STORAGE_ACCESS, access);
  } else {
    ctx.storage.remove(STORAGE_ACCESS);
  }
  if (refresh) {
    ctx.storage.set(STORAGE_REFRESH, refresh);
  } else {
    ctx.storage.remove(STORAGE_REFRESH);
  }
  if (access || refresh) {
    ctx.cookies.set(BASE_URL, "nb_in=1");
  }
}

function clearStoredTokens(ctx) {
  ctx.storage.remove(STORAGE_ACCESS);
  ctx.storage.remove(STORAGE_REFRESH);
  ctx.cookies.clear();
}

function syncSettingsTokens(ctx) {
  const rawAccess = String((ctx.settings && ctx.settings.accessToken) || "").trim();
  const rawRefresh = String((ctx.settings && ctx.settings.refreshToken) || "").trim();
  if (!rawAccess && !rawRefresh) {
    if (ctx.storage.get(STORAGE_SETTINGS_SIG)) {
      ctx.storage.remove(STORAGE_SETTINGS_SIG);
    }
    return;
  }

  const sig = ctx.crypto.md5(`${rawAccess}|${rawRefresh}`);
  if (ctx.storage.get(STORAGE_SETTINGS_SIG) === sig) {
    return;
  }

  const parsedAccess = rawAccess ? parseTokenInput(rawAccess) : { accessToken: "", refreshToken: "" };
  const access = parsedAccess.accessToken || (rawRefresh ? "" : rawAccess);
  const refresh = rawRefresh || parsedAccess.refreshToken;
  saveTokens(ctx, access, refresh);
  ctx.storage.set(STORAGE_SETTINGS_SIG, sig);
}

function getTokens(ctx) {
  syncSettingsTokens(ctx);
  return {
    accessToken: String(ctx.storage.get(STORAGE_ACCESS) || "").trim(),
    refreshToken: String(ctx.storage.get(STORAGE_REFRESH) || "").trim(),
  };
}

function decodeJwtPayload(ctx, token) {
  const parts = String(token || "").split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4;
    if (pad > 0) b64 += "=".repeat(4 - pad);
    const jsonStr = ctx.crypto.base64Decode(b64);
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function isJwtExpiringSoon(ctx, token, skewSecs = 45) {
  const payload = decodeJwtPayload(ctx, token);
  if (!payload || typeof payload.exp !== "number") return false;
  return Date.now() >= (payload.exp - skewSecs) * 1000;
}

function refreshAccessToken(ctx, refreshToken) {
  const cleanRefresh = String(refreshToken || "").trim();
  if (!cleanRefresh) {
    throw new Error("缺少 refresh_token，无法自动续期");
  }
  const resp = ctx.http.post(`${API_BASE}/auth/refresh`, {
    json: { refresh_token: cleanRefresh },
    headers: DEFAULT_HEADERS,
  });
  let body = null;
  try {
    body = resp.json();
  } catch {
    body = null;
  }
  const data = body && body.data;
  if (!resp.ok || !data || !data.access_token) {
    const msg =
      (body && (body.error || body.message)) || `Token 续期失败 (HTTP ${resp.status})`;
    throw new Error(String(msg));
  }
  const nextAccess = String(data.access_token).trim();
  const nextRefresh = String(data.refresh_token || cleanRefresh).trim();
  saveTokens(ctx, nextAccess, nextRefresh);
  return { accessToken: nextAccess, refreshToken: nextRefresh };
}

function safeJson(resp) {
  try {
    return resp.json();
  } catch {
    return null;
  }
}

function extractApiError(resp, body, fallback) {
  if (body && typeof body === "object") {
    if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
    if (typeof body.message === "string" && body.message.trim() && body.message !== "success") {
      return body.message.trim();
    }
  }
  return `${fallback} (HTTP ${resp.status})`;
}

/**
 * @param {import("../types/plugin-sdk.d.ts").PluginContext} ctx
 * @param {string} path
 * @param {Record<string, any>} [options]
 */
function apiRequest(ctx, path, options) {
  const opts = options || {};
  const method = opts.method || "GET";
  const authMode = opts.authMode || "optional";
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;

  let { accessToken, refreshToken } =
    authMode === "none" ? { accessToken: "", refreshToken: "" } : getTokens(ctx);

  if (authMode !== "none" && refreshToken && (!accessToken || isJwtExpiringSoon(ctx, accessToken))) {
    try {
      const refreshed = refreshAccessToken(ctx, refreshToken);
      accessToken = refreshed.accessToken;
      refreshToken = refreshed.refreshToken;
    } catch (e) {
      if (authMode === "required") throw e;
      clearStoredTokens(ctx);
      accessToken = "";
      refreshToken = "";
    }
  }

  if (authMode === "required" && !accessToken) {
    throw new Error("未配置有效的登录 Token");
  }

  const sendOnce = (bearer) => {
    /** @type {Record<string, string>} */
    const headers = { ...DEFAULT_HEADERS, ...(opts.headers || {}) };
    if (bearer) {
      headers.Authorization = `Bearer ${bearer}`;
    }
    /** @type {import("../types/plugin-sdk.d.ts").PluginHttpRequestOptions} */
    const reqOpts = { url, method, headers };
    if (opts.query) reqOpts.query = opts.query;
    if (opts.json !== undefined) reqOpts.json = opts.json;
    const resp = ctx.http.request(reqOpts);
    return { resp, body: safeJson(resp) };
  };

  let result = sendOnce(accessToken);

  if (result.resp.status === 401 && authMode !== "none") {
    if (refreshToken) {
      try {
        const refreshed = refreshAccessToken(ctx, refreshToken);
        accessToken = refreshed.accessToken;
        refreshToken = refreshed.refreshToken;
        result = sendOnce(accessToken);
      } catch (e) {
        if (authMode === "required") throw e;
        clearStoredTokens(ctx);
        accessToken = "";
        refreshToken = "";
      }
    }
    if (result.resp.status === 401 && authMode === "optional" && accessToken) {
      result = sendOnce("");
    }
  }

  return result;
}

function formatVipStatus(userObj, vipData) {
  if (vipData && typeof vipData === "object") {
    const d = vipData.data && typeof vipData.data === "object" ? vipData.data : vipData;
    const active = Boolean(d.is_vip || d.active || d.status === "active");
    const exp = formatDate(d.expires_at || d.expire_at || d.vip_expire_at || d.end_at);
    if (active) return exp ? `VIP (${exp})` : "VIP";
  }
  if (userObj && (userObj.is_vip || userObj.vip)) {
    const exp = formatDate(userObj.vip_expire_at || userObj.vip_expires_at);
    return exp ? `VIP (${exp})` : "VIP";
  }
  return "普通用户";
}

function fetchUserProfile(ctx) {
  const { accessToken, refreshToken } = getTokens(ctx);
  if (!accessToken && !refreshToken) {
    return { loggedIn: false, message: "未登录（免费章节可直接阅读）" };
  }
  try {
    const { resp, body } = apiRequest(ctx, "/users/me", { authMode: "required" });
    const u = body && body.data;
    if (!resp.ok || !u || (u.id == null && u.user_no == null)) {
      return {
        loggedIn: false,
        message: extractApiError(resp, body, "Token 校验失败"),
      };
    }

    let vipData = null;
    try {
      const vipRes = apiRequest(ctx, "/vip/status", { authMode: "required" });
      if (vipRes.resp.ok) vipData = vipRes.body;
    } catch {
      vipData = null;
    }

    return {
      loggedIn: true,
      userId: String(u.user_no || u.id || ""),
      nickname: String(u.nickname || u.display_name || u.username || u.email || `用户#${u.user_no || u.id}`),
      avatarUrl: resolveMediaUrl(u.avatar_url || u.avatar),
      vipLabel: formatVipStatus(u, vipData),
    };
  } catch (e) {
    return {
      loggedIn: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

function extractTagList(rawTags) {
  const out = [];
  for (const t of rawTags || []) {
    const name = typeof t === "string" ? t.trim() : t && t.name ? String(t.name).trim() : "";
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

function resolveAuthorName(b) {
  if (!b || typeof b !== "object") return "";
  if (b.is_imported && b.original_author) return String(b.original_author).trim();
  if (b.author && b.author.pen_name) return String(b.author.pen_name).trim();
  if (b.author_name) return String(b.author_name).trim();
  if (b.original_author) return String(b.original_author).trim();
  return "";
}

function buildBookKind(b) {
  const parts = [];
  const isFinished = b.status === "completed" || b.is_finished === true;
  parts.push(isFinished ? "完结" : "连载");
  if (b.is_original) parts.push("原创");
  if (b.is_vip_exclusive) parts.push("VIP专享");
  else if (b.has_paid_chapters || b.is_free === false) parts.push("含付费");

  const catName = (b.category && b.category.name) || b.category_name;
  if (catName) parts.push(String(catName).trim());

  for (const tag of extractTagList(b.tags).slice(0, 4)) {
    if (!parts.includes(tag)) parts.push(tag);
  }
  return parts.filter(Boolean).join(", ") || undefined;
}

function buildLastChapterSummary(b) {
  const parts = [];
  if (b.chapter_count != null) parts.push(`共${b.chapter_count}章`);
  const updated = formatDate(b.last_chapter_at || b.updated_at);
  if (updated) parts.push(updated);
  if (b.book_no) parts.push(`#${b.book_no}`);
  return parts.join(" · ") || undefined;
}

function mapBookItem(b) {
  const id = b && b.id;
  return {
    name: String((b && b.title) || "").trim(),
    author: resolveAuthorName(b),
    bookUrl: `${API_BASE}/books/${id}`,
    coverUrl: resolveMediaUrl(b && b.cover_url),
    intro: b && b.synopsis ? String(b.synopsis).trim() : undefined,
    kind: buildBookKind(b || {}),
    lastChapter: buildLastChapterSummary(b || {}),
    wordCount: formatWordCount(b && b.word_count),
  };
}

function parseBookRef(rawUrl) {
  const s = String(rawUrl || "").trim();
  let m = /\/api\/v1\/books\/by-no\/([^/?#]+)/i.exec(s);
  if (m) return { mode: "no", value: decodeURIComponent(m[1]) };
  m = /\/api\/v1\/books\/(\d+)/i.exec(s);
  if (m) return { mode: "id", value: m[1] };
  m = /\/book\/(\d+)/i.exec(s);
  if (m) return { mode: "no_or_id", value: m[1] };
  m = /^#?(\d+)$/.exec(s);
  if (m) return { mode: "no_or_id", value: m[1] };
  return null;
}

function fetchBookByNo(ctx, bookNo) {
  const { resp, body } = apiRequest(ctx, `/books/by-no/${encodeURIComponent(bookNo)}`);
  if (resp.ok && body && body.data && body.data.id != null) {
    if (body.data.title) return body.data;
    return fetchBookById(ctx, body.data.id);
  }
  return null;
}

function fetchBookById(ctx, bookId) {
  const { resp, body } = apiRequest(ctx, `/books/${encodeURIComponent(bookId)}`);
  if (resp.ok && body && body.data && body.data.id != null) {
    return body.data;
  }
  return null;
}

function resolveBookData(ctx, rawUrl) {
  const ref = parseBookRef(rawUrl);
  if (!ref) {
    throw new Error(`无法识别的爱丽丝书屋书籍地址: ${rawUrl}`);
  }
  if (ref.mode === "id") {
    const book = fetchBookById(ctx, ref.value);
    if (book) return book;
  } else if (ref.mode === "no") {
    const book = fetchBookByNo(ctx, ref.value);
    if (book) return book;
  } else {
    const byNo = fetchBookByNo(ctx, ref.value);
    if (byNo) return byNo;
    const byId = fetchBookById(ctx, ref.value);
    if (byId) return byId;
  }
  throw new Error(`未找到对应书籍 (${ref.value})`);
}

function resolveBookIdForToc(ctx, tocUrl, bookHint) {
  const candidates = [tocUrl, bookHint && bookHint.bookUrl, bookHint && bookHint.tocUrl];
  for (const raw of candidates) {
    if (!raw) continue;
    const ref = parseBookRef(raw);
    if (!ref) continue;
    if (ref.mode === "id") return ref.value;
    const resolved = resolveBookData(ctx, raw);
    return String(resolved.id);
  }
  throw new Error(`无法解析目录所属书籍 ID: ${tocUrl}`);
}

function parseChapterId(chapterUrl) {
  const s = String(chapterUrl || "").trim();
  const m =
    /\/api\/v1\/chapters\/(\d+)/i.exec(s) ||
    /\/read\/(\d+)/i.exec(s) ||
    /(\d+)\s*$/.exec(s);
  if (!m) {
    throw new Error(`无法识别的章节地址: ${chapterUrl}`);
  }
  return m[1];
}

function normalizeParagraphLines(rawText) {
  return String(rawText || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[\t \u00a0\u3000]+|[\t \u00a0\u3000]+$/g, ""))
    .filter((line) => line.length > 0);
}

function formatHtmlChapter(rawHtmlInput, showImages) {
  let html = String(rawHtmlInput || "").replace(ZERO_WIDTH_RE, "");

  html = html.replace(/<img\b([^>]*)>/gi, (full, attrs) => {
    if (!showImages) return "";
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const rawSrc = srcMatch ? srcMatch[1] || srcMatch[2] || srcMatch[3] : "";
    const resolved = resolveMediaUrl(rawSrc);
    if (!resolved) return "";
    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const alt = escapeHtml((altMatch && (altMatch[1] || altMatch[2])) || "章节插图");
    return `<img src="${escapeHtml(resolved)}" alt="${alt}" />`;
  });

  if (!showImages) {
    html = html.replace(/<figure\b[^>]*>\s*<\/figure>/gi, "");
  }

  let textWork = html;
  if (showImages) {
    textWork = textWork.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi, "\n[插图: $1]\n");
  }
  textWork = textWork
    .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "")
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|figure|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const lines = normalizeParagraphLines(decodeHtmlEntities(textWork));
  return {
    text: lines.join("\n\n"),
    html: html.trim(),
  };
}

function formatPlainTextChapter(rawTextInput, showImages) {
  const cleaned = String(rawTextInput || "").replace(ZERO_WIDTH_RE, "").replace(/\r\n?/g, "\n");
  const rawLines = cleaned.split("\n");
  const textParts = [];
  const htmlParts = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.replace(/^[\t \u00a0\u3000]+|[\t \u00a0\u3000]+$/g, "");
    if (!trimmed) continue;

    const mdImg = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (mdImg) {
      if (!showImages) continue;
      const resolved = resolveMediaUrl(mdImg[2]);
      if (resolved) {
        const alt = mdImg[1].trim() || "章节插图";
        textParts.push(`[插图: ${resolved}]`);
        htmlParts.push(`<figure><img src="${escapeHtml(resolved)}" alt="${escapeHtml(alt)}" /></figure>`);
      }
      continue;
    }

    textParts.push(trimmed);
    htmlParts.push(`<p>${escapeHtml(trimmed)}</p>`);
  }

  return {
    text: textParts.join("\n\n"),
    html: htmlParts.join("\n"),
  };
}

function formatChapterOutput(rawContent, rawAuthorNote, showImages, showAuthorNote) {
  const body = HTML_BLOCK_START_RE.test(String(rawContent || ""))
    ? formatHtmlChapter(rawContent, showImages)
    : formatPlainTextChapter(rawContent, showImages);

  let finalText = body.text;
  let finalHtml = body.html;

  if (showAuthorNote && rawAuthorNote) {
    const noteLines = normalizeParagraphLines(rawAuthorNote);
    if (noteLines.length > 0) {
      const noteTextBlock = `──────────\n作者的话：\n${noteLines.join("\n\n")}`;
      finalText = finalText ? `${finalText}\n\n${noteTextBlock}` : noteTextBlock;

      const noteHtmlParagraphs = noteLines.map((l) => `<p>${escapeHtml(l)}</p>`).join("");
      const noteHtmlBlock = `<hr /><blockquote><p><strong>作者的话</strong></p>${noteHtmlParagraphs}</blockquote>`;
      finalHtml = finalHtml ? `${finalHtml}\n${noteHtmlBlock}` : noteHtmlBlock;
    }
  }

  return { content: finalText, rawHtml: finalHtml };
}

function queryExploreBooks(ctx, categoryId, page, customLimit) {
  const rawCat = String(categoryId || "sort:last_chapter_at").trim();
  /** @type {Record<string, string | number>} */
  const query = {
    page: Math.max(1, Number(page || 1)),
    page_size: customLimit || PAGE_SIZE,
    sort_by: "last_chapter_at",
    sort_order: "desc",
  };

  if (rawCat.startsWith("sort:")) {
    query.sort_by = rawCat.slice(5) || "last_chapter_at";
  } else if (rawCat.startsWith("orig:")) {
    query.sort_by = rawCat.slice(5) || "hot";
    query.original = 1;
  } else if (rawCat.startsWith("cat:")) {
    const cid = Number(rawCat.slice(4));
    if (Number.isFinite(cid) && cid > 0) {
      query.category_id = cid;
      query.sort_by = "last_chapter_at";
    }
  }

  const { resp, body } = apiRequest(ctx, "/books", { query });
  if (!resp.ok || !body || !body.data) {
    throw new Error(extractApiError(resp, body, "获取榜单/分类列表失败"));
  }
  const books = Array.isArray(body.data.books) ? body.data.books : [];
  return books.map(mapBookItem).filter((b) => b.name);
}

function normalizeSortFilter(rawSort) {
  if (!rawSort) return { sortBy: "", sortOrder: "desc" };
  if (typeof rawSort === "string") {
    return { sortBy: rawSort.trim(), sortOrder: "desc" };
  }
  if (typeof rawSort === "object") {
    const sortBy = String(rawSort.value || rawSort.by || "").trim();
    const asc = rawSort.ascending === true || rawSort.order === "asc";
    return { sortBy, sortOrder: asc ? "asc" : "desc" };
  }
  return { sortBy: "", sortOrder: "desc" };
}

function isOriginalChecked(rawOrig) {
  if (rawOrig === true || rawOrig === "include" || rawOrig === "1") return 1;
  if (rawOrig === "exclude" || rawOrig === false) return 0;
  if (rawOrig && typeof rawOrig === "object") {
    if (Array.isArray(rawOrig.included) && rawOrig.included.includes("original")) return 1;
  }
  return null;
}

const CATEGORY_OPTIONS = [
  { label: "校园", value: "17" },
  { label: "都市", value: "20" },
  { label: "玄幻", value: "18" },
  { label: "奇幻", value: "28" },
  { label: "科幻", value: "25" },
  { label: "武侠", value: "22" },
  { label: "系统", value: "23" },
  { label: "穿越", value: "24" },
  { label: "同人", value: "27" },
  { label: "纯爱", value: "3" },
  { label: "言情", value: "16" },
  { label: "百合", value: "7" },
  { label: "耽美", value: "30" },
  { label: "反差", value: "5" },
  { label: "熟女", value: "13" },
  { label: "NTR", value: "12" },
  { label: "调教", value: "15" },
  { label: "乱伦", value: "21" },
  { label: "乡村", value: "19" },
  { label: "明星", value: "26" },
  { label: "萝莉", value: "8" },
  { label: "正太", value: "9" },
  { label: "伪娘", value: "10" },
  { label: "凌辱", value: "6" },
  { label: "重口", value: "4" },
  { label: "堕落", value: "2" },
  { label: "媚黑", value: "11" },
  { label: "经典", value: "29" },
  { label: "其他", value: "14" },
];

export default definePlugin({
  id: "alicesw",
  name: "爱丽丝书屋",
  version: "2.1.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "R18,中文",
  description:
    "爱丽丝书屋（https://www.alicesw.com）REST API v1，支持组件化发现首页、分类/排序筛选、链接直达解析、图形验证码账号密码登录与 Token 自动续期。",
  checkKeyword: "校园",
  rateLimit: "3/1000",
  weight: 60,
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "最新连载", id: "sort:last_chapter_at" },
    { title: "热门榜单", id: "sort:hot" },
    { title: "总阅读榜", id: "sort:view_count" },
    { title: "总收藏榜", id: "sort:favorite_count" },
    { title: "字数排行", id: "sort:word_count" },
    { title: "最新入库", id: "sort:created_at" },
    { title: "原创精品", id: "orig:hot" },
    ...CATEGORY_OPTIONS.map((c) => ({ title: c.label, id: `cat:${c.value}` })),
  ],
  filters: [
    {
      key: "category",
      label: "作品分类",
      type: "select",
      options: CATEGORY_OPTIONS,
    },
    {
      key: "sort",
      label: "排序方式",
      type: "sort",
      canAscend: true,
      default: "last_chapter_at",
      options: [
        { label: "最新更新", value: "last_chapter_at" },
        { label: "热门综合", value: "hot" },
        { label: "总阅读量", value: "view_count" },
        { label: "总收藏数", value: "favorite_count" },
        { label: "作品字数", value: "word_count" },
        { label: "最新入库", value: "created_at" },
      ],
    },
    {
      key: "original",
      label: "仅看站内原创",
      type: "check",
      canExclude: false,
    },
  ],
  settings: [
    {
      key: "readingGroup",
      label: "正文排版与显示",
      type: "group",
      footer: "修改后重新刷新章节即可生效。",
      items: [
        {
          key: "showAuthorNote",
          label: "正文显示作者的话",
          type: "switch",
          default: true,
          description: "在章节末尾附加作者有话说（author_note）",
        },
        {
          key: "showImages",
          label: "正文显示插图",
          type: "switch",
          default: true,
          description: "保留章节正文中的插图内容",
        },
      ],
    },
    {
      key: "tokenGroup",
      label: "高级 Token 备份（可选）",
      type: "group",
      footer: "推荐优先使用上方「账号密码」或「Cookie」标签页登录；此处仅作备用手动注入。",
      items: [
        {
          key: "accessToken",
          label: "Access Token（可选）",
          type: "password",
          default: "",
          placeholder: "eyJ...",
          description: "浏览器登录后 localStorage 中的 access_token",
        },
        {
          key: "refreshToken",
          label: "Refresh Token（可选，用于自动续期）",
          type: "password",
          default: "",
          placeholder: "浏览器 localStorage 中的 refresh_token",
          description: "配置后可在 access_token 过期时自动调用 /api/v1/auth/refresh 无感续期",
        },
      ],
    },
  ],
  auth: {
    description:
      "免费章节无需登录即可阅读。如需阅读已购或 VIP 章节，可直接使用「账号密码」输入邮箱与图形验证码登录，或在「Cookie」标签页粘贴浏览器 Token。",
    cookieHint:
      '粘贴 {"access_token":"...","refresh_token":"..."} 或 access_token=...; refresh_token=...',
    refreshes: ["content", "home", "explore"],
    password: {
      getCaptcha(ctx) {
        const resp = ctx.http.post(`${API_BASE}/auth/captcha`, {
          json: {},
          headers: DEFAULT_HEADERS,
        });
        const body = safeJson(resp);
        const data = body && body.data;
        if (!resp.ok || !data || !data.captcha_id || !data.image) {
          throw new Error(extractApiError(resp, body, "加载图形验证码失败"));
        }
        return {
          captchaId: String(data.captcha_id),
          captchaImage: String(data.image),
        };
      },
      login(ctx, { username, password, captchaId, captchaCode }) {
        const email = String(username || "").trim();
        const pwd = String(password || "");
        const cid = String(captchaId || "").trim();
        const answer = String(captchaCode || "").trim();
        if (!email || !pwd) {
          throw new Error("请输入爱丽丝书屋邮箱账号与密码");
        }
        if (!cid || !answer) {
          throw new Error("请输入右侧图形验证码");
        }

        const resp = ctx.http.post(`${API_BASE}/auth/login`, {
          json: {
            email,
            password: pwd,
            captcha_id: cid,
            captcha_answer: answer,
          },
          headers: DEFAULT_HEADERS,
        });
        const body = safeJson(resp);
        const data = body && body.data;
        if (!resp.ok || !data || (!data.access_token && !data.refresh_token)) {
          return {
            ok: false,
            message: extractApiError(resp, body, "登录失败，请检查账号密码或验证码"),
          };
        }

        saveTokens(ctx, data.access_token || "", data.refresh_token || "");
        const profile = fetchUserProfile(ctx);
        return {
          ok: true,
          message: "爱丽丝书屋登录成功",
          profile,
        };
      },
    },
    cookie: {
      hint:
        '在浏览器控制台执行 JSON.stringify({ access_token: localStorage.access_token, refresh_token: localStorage.refresh_token }) 后粘贴结果',
      login(ctx, { cookie }) {
        const parsed = parseTokenInput(cookie);
        if (!parsed.accessToken && !parsed.refreshToken) {
          throw new Error("未识别到有效的 access_token 或 refresh_token");
        }
        saveTokens(ctx, parsed.accessToken, parsed.refreshToken);

        if (parsed.refreshToken && (!parsed.accessToken || isJwtExpiringSoon(ctx, parsed.accessToken))) {
          try {
            refreshAccessToken(ctx, parsed.refreshToken);
          } catch (e) {
            clearStoredTokens(ctx);
            throw e;
          }
        }

        const profile = fetchUserProfile(ctx);
        if (!profile.loggedIn) {
          clearStoredTokens(ctx);
          return {
            ok: false,
            message: profile.message || "Token 校验失败，请确认凭证未过期",
            profile,
          };
        }
        return {
          ok: true,
          message: "Token 验证成功",
          profile,
        };
      },
    },
    getProfile(ctx) {
      return fetchUserProfile(ctx);
    },
    logout(ctx) {
      const { accessToken, refreshToken } = getTokens(ctx);
      if (accessToken || refreshToken) {
        try {
          /** @type {Record<string, string>} */
          const headers = { ...DEFAULT_HEADERS };
          if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
          ctx.http.post(`${API_BASE}/auth/logout`, {
            json: { refresh_token: refreshToken || "" },
            headers,
          });
        } catch {
          // Ignore upstream logout failure when clearing local session
        }
      }
      clearStoredTokens(ctx);
      return { ok: true };
    },
  },
  resolveUrl(ctx, { url }) {
    const s = String(url || "").trim();
    if (!/^https?:\/\/(?:www\.)?alicesw\.com\b/i.test(s)) {
      return null;
    }

    const chMatch = /\/(?:read|api\/v1\/chapters)\/(\d+)/i.exec(s);
    if (chMatch) {
      const chId = chMatch[1];
      const { resp, body } = apiRequest(ctx, `/chapters/${encodeURIComponent(chId)}`);
      const chMeta = body && body.data && (body.data.chapter || body.data);
      const bookId =
        (chMeta && (chMeta.book_id || (chMeta.book && chMeta.book.id))) ||
        (body && body.data && body.data.book_id);
      if (resp.ok && bookId != null) {
        const book = fetchBookById(ctx, bookId);
        return {
          kind: "chapter",
          bookUrl: `${API_BASE}/books/${bookId}`,
          tocUrl: `${API_BASE}/books/${bookId}/chapters`,
          chapterUrl: `${API_BASE}/chapters/${chId}`,
          title: (book && String(book.title || "").trim()) || String((chMeta && chMeta.title) || ""),
          author: book ? resolveAuthorName(book) : undefined,
          coverUrl: book ? resolveMediaUrl(book.cover_url) : undefined,
        };
      }
    }

    const ref = parseBookRef(s);
    if (ref) {
      const b = resolveBookData(ctx, s);
      return {
        kind: "item",
        bookUrl: `${API_BASE}/books/${b.id}`,
        tocUrl: `${API_BASE}/books/${b.id}/chapters`,
        title: String(b.title || "").trim(),
        author: resolveAuthorName(b),
        coverUrl: resolveMediaUrl(b.cover_url),
      };
    }

    return null;
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];

    const hotItems = queryExploreBooks(ctx, "sort:hot", 1, 6);
    if (hotItems.length > 0) {
      sections.push({
        id: "hot-banner",
        title: "热门强推",
        subtitle: "近期热度最高的人气作品",
        style: "banner",
        moreCategoryId: "sort:hot",
        items: hotItems,
      });
    }

    const origItems = queryExploreBooks(ctx, "orig:hot", 1, 10);
    if (origItems.length > 0) {
      sections.push({
        id: "orig-scroller",
        title: "站内原创精选",
        subtitle: "驻站作者独家连载与完结佳作",
        style: "scroller",
        moreCategoryId: "orig:hot",
        items: origItems,
      });
    }

    const latestItems = queryExploreBooks(ctx, "sort:last_chapter_at", 1, 9);
    if (latestItems.length > 0) {
      sections.push({
        id: "latest-list",
        title: "最新章节更新",
        subtitle: "实时同步最新发布的连载章节",
        style: "list",
        moreCategoryId: "sort:last_chapter_at",
        items: latestItems,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const kw = String(keyword || "").trim();
    const pageNum = Math.max(1, Number(page || 1));
    const flt = filters && typeof filters === "object" ? filters : {};
    const catId = Number(flt.category || 0);
    const { sortBy, sortOrder } = normalizeSortFilter(flt.sort);
    const origFlag = isOriginalChecked(flt.original);

    if (!kw) {
      /** @type {Record<string, string | number>} */
      const query = {
        page: pageNum,
        page_size: PAGE_SIZE,
        sort_by: sortBy || "last_chapter_at",
        sort_order: sortOrder,
      };
      if (Number.isFinite(catId) && catId > 0) query.category_id = catId;
      if (origFlag === 1) query.original = 1;

      const { resp, body } = apiRequest(ctx, "/books", { query });
      if (!resp.ok || !body || !body.data) {
        throw new Error(extractApiError(resp, body, "按条件筛选作品失败"));
      }
      const books = Array.isArray(body.data.books) ? body.data.books : [];
      return books.map(mapBookItem).filter((b) => b.name);
    }

    if (/^https?:\/\//i.test(kw) || /^#\d+$/.test(kw)) {
      if (pageNum > 1) return [];
      try {
        const exact = resolveBookData(ctx, kw);
        return exact ? [mapBookItem(exact)] : [];
      } catch {
        return [];
      }
    }

    const out = [];
    let exactId = null;
    if (pageNum === 1 && /^\d+$/.test(kw) && !(Number.isFinite(catId) && catId > 0) && origFlag !== 1) {
      const byNo = fetchBookByNo(ctx, kw);
      if (byNo && byNo.id != null) {
        exactId = byNo.id;
        out.push(mapBookItem(byNo));
      }
    }

    /** @type {Record<string, string | number>} */
    const searchQuery = {
      q: kw,
      page: pageNum,
      page_size: PAGE_SIZE,
    };
    if (Number.isFinite(catId) && catId > 0) searchQuery.category_id = catId;
    if (sortBy) {
      searchQuery.sort_by = sortBy;
      searchQuery.sort_order = sortOrder;
    }
    if (origFlag === 1) searchQuery.original = 1;

    const { resp, body } = apiRequest(ctx, "/search/books", {
      query: searchQuery,
    });
    if (!resp.ok || !body || !body.data) {
      if (out.length > 0) return out;
      throw new Error(extractApiError(resp, body, "搜索书籍失败"));
    }

    const items = Array.isArray(body.data.items)
      ? body.data.items
      : Array.isArray(body.data.books)
        ? body.data.books
        : [];
    for (const item of items) {
      if (!item || (exactId != null && item.id === exactId)) continue;
      if (Number.isFinite(catId) && catId > 0) {
        const itemCatId = Number((item.category && item.category.id) || item.category_id || 0);
        if (itemCatId > 0 && itemCatId !== catId) continue;
      }
      if (origFlag === 1 && item.is_original === false) continue;
      const mapped = mapBookItem(item);
      if (mapped.name) out.push(mapped);
    }
    return out;
  },
  explore(ctx, { categoryId, page }) {
    return queryExploreBooks(ctx, categoryId, page);
  },
  getBookInfo(ctx, { bookUrl }) {
    const b = resolveBookData(ctx, bookUrl);
    const mapped = mapBookItem(b);
    const metaLines = [];
    if (b.book_no) metaLines.push(`书号：#${b.book_no}`);
    const catName = (b.category && b.category.name) || b.category_name;
    if (catName) metaLines.push(`分类：${catName}`);
    const tags = extractTagList(b.tags);
    if (tags.length > 0) metaLines.push(`标签：${tags.join(" / ")}`);

    const stats = [];
    const wc = formatWordCount(b.word_count);
    if (wc) stats.push(wc);
    if (b.chapter_count != null) stats.push(`${b.chapter_count}章`);
    if (b.favorite_count != null) stats.push(`${b.favorite_count}收藏`);
    if (b.view_count != null) stats.push(`${b.view_count}阅读`);
    if (stats.length > 0) metaLines.push(`数据：${stats.join(" · ")}`);

    const synopsis = String(b.synopsis || "").trim();
    if (synopsis) {
      metaLines.push(`\n${synopsis}`);
    }

    return {
      ...mapped,
      bookUrl: `${API_BASE}/books/${b.id}`,
      tocUrl: `${API_BASE}/books/${b.id}/chapters`,
      intro: metaLines.join("\n") || mapped.intro,
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const bookId = resolveBookIdForToc(ctx, tocUrl, book);
    const { resp, body } = apiRequest(ctx, `/books/${encodeURIComponent(bookId)}/chapters`);
    if (!resp.ok || !body || !Array.isArray(body.data)) {
      throw new Error(extractApiError(resp, body, "获取章节目录失败"));
    }

    const chapters = [];
    let lastVolumeKey = "";

    for (const ch of body.data) {
      if (!ch) continue;

      const vol = ch.volume;
      if (vol && typeof vol === "object" && !vol.is_default && vol.title) {
        const volTitle = String(vol.title).trim();
        const volKey = String(vol.id || volTitle);
        if (volTitle && volKey !== lastVolumeKey) {
          lastVolumeKey = volKey;
          chapters.push({
            title: volTitle,
            url: "",
            isVolume: true,
          });
        }
      }

      const chapterId = ch.chapter_no || ch.id;
      if (!chapterId) continue;

      let title = String(ch.display_title || ch.title || `第${ch.chapter_number || ""}章`).trim();
      const isLocked = ch.is_free === false && !ch.is_unlocked && !ch.is_purchased;
      if (isLocked) {
        if (ch.vip_readable) {
          title = `[VIP] ${title}`;
        } else if (Number(ch.unlock_price) > 0) {
          title = `[${ch.unlock_price}币] ${title}`;
        } else {
          title = `[付费] ${title}`;
        }
      }

      chapters.push({
        title,
        url: `${API_BASE}/chapters/${chapterId}`,
        updateTime: formatDate(ch.published_at || ch.updated_at || ch.created_at),
      });
    }

    return chapters;
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const chapterId = parseChapterId(chapterUrl);
    const { resp, body } = apiRequest(ctx, `/chapters/${encodeURIComponent(chapterId)}`);

    if (resp.status === 401) {
      throw new Error(
        "本章需要登录后阅读，请在书源「登录」中粘贴爱丽丝书屋 Token（access_token / refresh_token）"
      );
    }
    if (!resp.ok || !body || !body.data) {
      throw new Error(extractApiError(resp, body, "获取章节正文失败"));
    }

    const data = body.data;
    const chMeta = data.chapter || {};
    if (data.can_read !== true) {
      const { accessToken, refreshToken } = getTokens(ctx);
      const loggedInHint = accessToken || refreshToken;
      if (!loggedInHint) {
        throw new Error(
          "本章为付费或 VIP 章节，请先在书源「登录」中填入爱丽丝书屋 Token 后重试"
        );
      }
      if (chMeta.vip_readable) {
        throw new Error("本章为 VIP 章节，当前账号尚未开通 VIP 或未解锁该章节");
      }
      const price = Number(chMeta.unlock_price || 0);
      throw new Error(
        price > 0
          ? `本章需消耗 ${price} 书币解锁，请先在爱丽丝书屋网页端购买后再阅读`
          : "当前账号暂无权限阅读本章，请先在网页端解锁后重试"
      );
    }

    const showImages = ctx.settings.showImages !== false;
    const showAuthorNote = ctx.settings.showAuthorNote !== false;
    const formatted = formatChapterOutput(
      data.content || "",
      data.author_note || "",
      showImages,
      showAuthorNote
    );

    const rawTitle = String(
      chMeta.display_title || chMeta.title || (chapter && chapter.title) || ""
    )
      .replace(/^\[(?:VIP|\d+币|付费)\]\s*/, "")
      .trim();

    return {
      title: rawTitle || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
});
