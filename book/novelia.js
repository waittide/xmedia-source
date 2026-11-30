/// <reference path="../types/plugin-sdk.d.ts" />

const DEFAULT_SITE_BASE = "https://n.novelia.cc";
const DEFAULT_AUTH_BASE = "https://auth.novelia.cc/api/v1/auth";
const PAGE_SIZE = 24;

const STORAGE_ACCESS = "novelia_access_token";
const STORAGE_REFRESH = "novelia_refresh_token";
const STORAGE_AUTH_BASE = "novelia_auth_base";

const ALL_PROVIDERS = ["kakuyomu", "syosetu", "novelup", "hameln", "pixiv", "alphapolis"];

const PROVIDER_LABELS = {
  kakuyomu: "Kakuyomu",
  syosetu: "成为小说家吧",
  novelup: "Novelup",
  hameln: "Hameln",
  pixiv: "Pixiv",
  alphapolis: "Alphapolis",
};

const ROLE_LABELS = {
  admin: "管理员",
  maintainer: "维护者",
  trusted: "信任用户",
  member: "正式会员",
  restricted: "受限用户",
  banned: "已封禁",
};

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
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

function getApiBase(ctx) {
  return `${getSiteBase(ctx)}/api`;
}

function getAuthBase(ctx) {
  const site = getSiteBase(ctx);
  if (/^https?:\/\/n\.novelia\.cc$/i.test(site)) {
    return DEFAULT_AUTH_BASE;
  }
  return `${site}/api/v1/auth`;
}

function getRequestHeaders(ctx, extra) {
  const site = getSiteBase(ctx);
  return {
    ...DEFAULT_HEADERS,
    Referer: `${site}/`,
    ...(extra || {}),
  };
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatWordCount(chars) {
  const n = Number(chars || 0);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, "")}万字`;
  }
  return `${Math.trunc(n)}字`;
}

function formatUnixDate(ts) {
  const n = Number(ts || 0);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms + 8 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return undefined;
  const pad = (x) => (x < 10 ? "0" : "") + x;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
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

function isJwtExpiringSoon(ctx, token, skewSecs = 60) {
  const payload = decodeJwtPayload(ctx, token);
  if (!payload || typeof payload.exp !== "number") return false;
  return Date.now() >= (payload.exp - skewSecs) * 1000;
}

function extractCookieValueFromHeader(headers, cookieName) {
  if (!headers || typeof headers !== "object") return "";
  const raw =
    headers["set-cookie"] ||
    headers["Set-Cookie"] ||
    headers["SET-COOKIE"] ||
    "";
  if (!raw) return "";
  const re = new RegExp(`(?:^|[,;\\s])${cookieName}=([^;\\s,]+)`);
  const m = re.exec(String(raw));
  return m ? m[1].trim() : "";
}

function saveTokens(ctx, accessToken, refreshToken, authBase) {
  const access = String(accessToken || "").trim();
  const refresh = String(refreshToken || "").trim();
  if (access) {
    ctx.storage.set(STORAGE_ACCESS, access);
  } else {
    ctx.storage.remove(STORAGE_ACCESS);
  }
  if (refresh) {
    ctx.storage.set(STORAGE_REFRESH, refresh);
    const targetAuthBase = authBase || getAuthBase(ctx);
    ctx.storage.set(STORAGE_AUTH_BASE, targetAuthBase);
    try {
      const originMatch = /^(https?:\/\/[^/]+)/i.exec(targetAuthBase);
      if (originMatch) {
        ctx.cookies.set(originMatch[1], `refresh-token=${refresh}`);
      }
    } catch {
      // Ignore cookie jar errors if storage already holds refresh token
    }
  }
}

function clearTokens(ctx) {
  ctx.storage.remove(STORAGE_ACCESS);
  ctx.storage.remove(STORAGE_REFRESH);
  ctx.storage.remove(STORAGE_AUTH_BASE);
  ctx.cookies.clear();
}

function getStoredTokens(ctx) {
  const authBase = ctx.storage.get(STORAGE_AUTH_BASE) || getAuthBase(ctx);
  let refreshToken = String(ctx.storage.get(STORAGE_REFRESH) || "").trim();
  if (!refreshToken) {
    const originMatch = /^(https?:\/\/[^/]+)/i.exec(authBase);
    if (originMatch) {
      refreshToken = String(ctx.cookies.get(originMatch[1], "refresh-token") || "").trim();
    }
  }
  return {
    accessToken: String(ctx.storage.get(STORAGE_ACCESS) || "").trim(),
    refreshToken,
    authBase,
  };
}

function hasValidSession(ctx) {
  const { accessToken, refreshToken } = getStoredTokens(ctx);
  if (refreshToken) return true;
  if (!accessToken) return false;
  return !isJwtExpiringSoon(ctx, accessToken, 0);
}

function refreshAccessToken(ctx) {
  const { refreshToken, authBase } = getStoredTokens(ctx);
  if (!refreshToken) {
    throw new Error("缺少登录凭证，请重新登录轻小说机翻机器人");
  }
  const headers = getRequestHeaders(ctx, {
    Cookie: `refresh-token=${refreshToken}`,
  });
  const resp = ctx.http.post(`${authBase}/refresh`, {
    query: { app: "n" },
    headers,
  });
  const tokenText = String(resp.text || "").trim();
  if (!resp.ok || !decodeJwtPayload(ctx, tokenText)) {
    const msg = tokenText || `令牌续期失败 (HTTP ${resp.status})`;
    throw new Error(msg);
  }
  const nextRefresh =
    extractCookieValueFromHeader(resp.headers, "refresh-token") || refreshToken;
  saveTokens(ctx, tokenText, nextRefresh, authBase);
  return tokenText;
}

function ensureAccessToken(ctx, required) {
  let { accessToken, refreshToken } = getStoredTokens(ctx);
  if (accessToken && !isJwtExpiringSoon(ctx, accessToken, 60)) {
    return accessToken;
  }
  if (refreshToken) {
    try {
      return refreshAccessToken(ctx);
    } catch (e) {
      if (required) throw e;
      clearTokens(ctx);
      return "";
    }
  }
  if (required) {
    throw new Error("请先在书源「登录与配置」中登录轻小说机翻机器人账号");
  }
  return "";
}

function extractErrorText(resp, fallback) {
  const text = String((resp && resp.text) || "").trim();
  if (text && text.length < 240 && !text.startsWith("<")) {
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === "object") {
        const msg = obj.message || obj.error || obj.detail;
        if (typeof msg === "string" && msg.trim()) return msg.trim();
      }
    } catch {
      return text;
    }
  }
  return `${fallback} (HTTP ${resp ? resp.status : "ERR"})`;
}

function safeJson(resp) {
  try {
    return resp.json();
  } catch {
    return null;
  }
}

/**
 * @param {import("../types/plugin-sdk.d.ts").PluginContext} ctx
 * @param {string} path
 * @param {{ method?: "GET"|"POST"|"PUT"|"DELETE"; query?: Record<string, any>; json?: unknown; authMode?: "optional"|"required"|"none" }} [options]
 */
function apiRequest(ctx, path, options) {
  const opts = options || {};
  const method = opts.method || "GET";
  const authMode = opts.authMode || "optional";
  const url = path.startsWith("http") ? path : `${getApiBase(ctx)}${path}`;

  let token = authMode === "none" ? "" : ensureAccessToken(ctx, authMode === "required");
  const buildHeaders = (tk) => {
    const h = getRequestHeaders(ctx);
    if (tk) h.Authorization = `Bearer ${tk}`;
    return h;
  };

  let resp = ctx.http.request({
    url,
    method,
    query: opts.query,
    json: opts.json,
    headers: buildHeaders(token),
  });

  if (resp.status === 401 && authMode !== "none") {
    const { refreshToken } = getStoredTokens(ctx);
    if (refreshToken) {
      try {
        token = refreshAccessToken(ctx);
        resp = ctx.http.request({
          url,
          method,
          query: opts.query,
          json: opts.json,
          headers: buildHeaders(token),
        });
      } catch {
        clearTokens(ctx);
      }
    }
  }

  return { resp, data: safeJson(resp) };
}

function buildProfileFromToken(ctx, token) {
  const payload = decodeJwtPayload(ctx, token);
  if (!payload || !payload.sub) {
    return { loggedIn: false, message: "登录状态无效" };
  }
  const roleKey = String(payload.role || "member");
  const roleLabel = ROLE_LABELS[roleKey] || roleKey;
  const createdDate = formatUnixDate(payload.crat);
  const vipLabel = createdDate ? `${roleLabel} · 注册于 ${createdDate}` : roleLabel;
  return {
    loggedIn: true,
    userId: payload.uid != null ? String(payload.uid) : String(payload.sub),
    nickname: String(payload.sub),
    vipLabel,
  };
}

function resolveEffectiveLevel(ctx, explicitLevel) {
  const raw = String(explicitLevel == null ? "" : explicitLevel).trim();
  const loggedIn = hasValidSession(ctx);

  if (raw === "0" || raw === "1" || raw === "2") {
    if ((raw === "0" || raw === "2") && !loggedIn) {
      throw new Error("浏览 R18 或全部分级内容需先登录轻小说机翻机器人账号");
    }
    return Number(raw);
  }

  const includeR18 = Boolean(ctx && ctx.settings && ctx.settings.includeR18);
  return includeR18 && loggedIn ? 0 : 1;
}

function buildNovelUrl(ctx, providerId, novelId) {
  return `${getSiteBase(ctx)}/novel/${encodeURIComponent(providerId)}/${encodeURIComponent(novelId)}`;
}

function buildChapterUrl(ctx, providerId, novelId, chapterId) {
  return `${buildNovelUrl(ctx, providerId, novelId)}/${encodeURIComponent(chapterId)}`;
}

function formatTranslationSummary(item) {
  const total = Number(item.total || item.jp || 0);
  const parts = [];
  if (Number(item.sakura) > 0) parts.push(`Sakura ${item.sakura}`);
  if (Number(item.gpt) > 0) parts.push(`GPT ${item.gpt}`);
  if (Number(item.youdao) > 0) parts.push(`有道 ${item.youdao}`);
  if (Number(item.baidu) > 0) parts.push(`百度 ${item.baidu}`);
  if (total > 0 && parts.length > 0) {
    return `共${total}话 · ${parts.join(" / ")}`;
  }
  if (total > 0) return `共${total}话`;
  return undefined;
}

/**
 * @param {import("../types/plugin-sdk.d.ts").PluginContext} ctx
 * @param {Record<string, any>} item
 * @returns {import("../types/plugin-sdk.d.ts").BookSearchItem}
 */
function mapOutlineItem(ctx, item) {
  const providerId = String(item.providerId || "").trim();
  const novelId = String(item.novelId || "").trim();
  const titleZh = String(item.titleZh || "").trim();
  const titleJp = String(item.titleJp || "").trim();
  const name = titleZh || titleJp || `${providerId}/${novelId}`;

  const providerLabel = PROVIDER_LABELS[providerId] || providerId;
  const kindParts = [];
  if (providerLabel) kindParts.push(providerLabel);
  if (item.type) kindParts.push(String(item.type));
  if (Array.isArray(item.attentions)) {
    for (const att of item.attentions) {
      if (att && !kindParts.includes(String(att))) kindParts.push(String(att));
    }
  }
  if (Array.isArray(item.keywords)) {
    for (const kw of item.keywords.slice(0, 4)) {
      if (kw && !kindParts.includes(String(kw))) kindParts.push(String(kw));
    }
  }

  const introParts = [];
  if (titleZh && titleJp && titleZh !== titleJp) {
    introParts.push(`原名：${titleJp}`);
  }
  if (item.extra) {
    introParts.push(String(item.extra));
  }
  const transSummary = formatTranslationSummary(item);
  if (transSummary) introParts.push(`译文：${transSummary}`);
  const updateDate = formatUnixDate(item.updateAt || item.lastReadAt);
  if (updateDate) introParts.push(`更新：${updateDate}`);

  return {
    name,
    author: providerLabel || undefined,
    bookUrl: buildNovelUrl(ctx, providerId, novelId),
    intro: introParts.join("\n") || undefined,
    kind: kindParts.join(", ") || undefined,
    lastChapter: transSummary,
  };
}

function parseNovelRef(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return null;

  // Match /novel/{provider}/{novelId}/{chapterId}
  let m = /\/novel\/([a-z0-9_-]+)\/([^/?#]+)\/([^/?#]+)/i.exec(s);
  if (m) {
    const providerId = decodeURIComponent(m[1]);
    const novelId = decodeURIComponent(m[2]);
    const chapterId = decodeURIComponent(m[3]);
    if (ALL_PROVIDERS.includes(providerId)) {
      return { kind: "chapter", providerId, novelId, chapterId };
    }
  }

  // Match /api/novel/{provider}/{novelId}/chapter/{chapterId}
  m = /\/api\/novel\/([a-z0-9_-]+)\/([^/?#]+)\/chapter\/([^/?#]+)/i.exec(s);
  if (m) {
    return {
      kind: "chapter",
      providerId: decodeURIComponent(m[1]),
      novelId: decodeURIComponent(m[2]),
      chapterId: decodeURIComponent(m[3]),
    };
  }

  // Match /novel/{provider}/{novelId} or /api/novel/{provider}/{novelId}
  m = /\/(?:api\/)?novel\/([a-z0-9_-]+)\/([^/?#]+)/i.exec(s);
  if (m) {
    const providerId = decodeURIComponent(m[1]);
    const novelId = decodeURIComponent(m[2]);
    if (ALL_PROVIDERS.includes(providerId)) {
      return { kind: "item", providerId, novelId };
    }
  }

  return null;
}

function queryWebNovelList(ctx, params) {
  const p = params || {};
  const page = Math.max(1, Number(p.page || 1));
  const pageSize = Math.max(1, Math.min(50, Number(p.pageSize || PAGE_SIZE)));
  const provider =
    String(p.provider || "").trim() || ALL_PROVIDERS.join(",");
  const type = Number(p.type || 0);
  const translate = Number(p.translate || 0);
  const sort = Number(p.sort || 0);
  const level = resolveEffectiveLevel(ctx, p.level);

  const query = {
    page: page - 1,
    pageSize,
    provider,
    type,
    level,
    translate,
    sort,
  };
  const kw = String(p.query || "").trim();
  if (kw) query.query = kw;

  const { resp, data } = apiRequest(ctx, "/novel", { query });
  if (!resp.ok || !data || !Array.isArray(data.items)) {
    throw new Error(extractErrorText(resp, "获取网络小说列表失败"));
  }
  return data.items.map((item) => mapOutlineItem(ctx, item));
}

function querySyosetuRank(ctx, range, page) {
  const query = {
    type: "综合",
    range: range || "每日",
    status: "全部",
    page: Math.max(1, Number(page || 1)),
  };
  const { resp, data } = apiRequest(ctx, "/novel/rank/syosetu", { query });
  if (!resp.ok || !data || !Array.isArray(data.items)) {
    throw new Error(extractErrorText(resp, "获取成为小说家排行榜失败"));
  }
  return data.items.map((item) => mapOutlineItem(ctx, item));
}

function queryFavoredWebNovels(ctx, page, pageSize) {
  const p = Math.max(1, Number(page || 1));
  const size = Math.max(1, Math.min(50, Number(pageSize || PAGE_SIZE)));
  const { resp: listResp, data: listData } = apiRequest(ctx, "/user/favored", {
    authMode: "required",
  });
  let folderId = "default";
  if (listResp.ok && listData && Array.isArray(listData.favoredWeb) && listData.favoredWeb.length > 0) {
    folderId = String(listData.favoredWeb[0].id || "default");
  }
  const { resp, data } = apiRequest(ctx, `/user/favored-web/${encodeURIComponent(folderId)}`, {
    authMode: "required",
    query: { page: p - 1, pageSize: size, sort: "update" },
  });
  if (!resp.ok || !data || !Array.isArray(data.items)) {
    throw new Error(extractErrorText(resp, "获取收藏书架失败"));
  }
  return data.items.map((item) => mapOutlineItem(ctx, item));
}

function queryReadHistory(ctx, page, pageSize) {
  const p = Math.max(1, Number(page || 1));
  const size = Math.max(1, Math.min(50, Number(pageSize || PAGE_SIZE)));
  const { resp, data } = apiRequest(ctx, "/user/read-history", {
    authMode: "required",
    query: { page: p - 1, pageSize: size },
  });
  if (!resp.ok || !data || !Array.isArray(data.items)) {
    throw new Error(extractErrorText(resp, "获取阅读历史失败"));
  }
  return data.items.map((item) => mapOutlineItem(ctx, item));
}

function queryExploreCategory(ctx, categoryId, page, pageSize) {
  const cat = String(categoryId || "latest").trim();
  switch (cat) {
    case "latest":
      return queryWebNovelList(ctx, { page, pageSize, sort: 0 });
    case "popular":
      return queryWebNovelList(ctx, { page, pageSize, sort: 1 });
    case "sakura":
      return queryWebNovelList(ctx, { page, pageSize, translate: 2, sort: 0 });
    case "gpt":
      return queryWebNovelList(ctx, { page, pageSize, translate: 1, sort: 0 });
    case "syosetu":
    case "kakuyomu":
    case "hameln":
    case "pixiv":
    case "novelup":
    case "alphapolis":
      return queryWebNovelList(ctx, { page, pageSize, provider: cat, sort: 0 });
    case "rank:syosetu:daily":
      return querySyosetuRank(ctx, "每日", page);
    case "rank:syosetu:weekly":
      return querySyosetuRank(ctx, "每周", page);
    case "rank:syosetu:monthly":
      return querySyosetuRank(ctx, "每月", page);
    case "r18":
      return queryWebNovelList(ctx, { page, pageSize, level: 2, sort: 0 });
    case "history":
      return queryReadHistory(ctx, page, pageSize);
    case "favored":
      return queryFavoredWebNovels(ctx, page, pageSize);
    default:
      return queryWebNovelList(ctx, { page, pageSize, sort: 0 });
  }
}

function getTranslationPriority(orderSetting) {
  switch (String(orderSetting || "sakura_gpt_youdao")) {
    case "gpt_sakura_youdao":
      return ["gpt", "sakura", "youdao", "baidu"];
    case "youdao_sakura_gpt":
      return ["youdao", "sakura", "gpt", "baidu"];
    case "baidu_sakura_gpt":
      return ["baidu", "sakura", "gpt", "youdao"];
    default:
      return ["sakura", "gpt", "youdao", "baidu"];
  }
}

function pickTranslationParagraphs(ch, orderSetting) {
  const map = {
    sakura: { label: "Sakura", paragraphs: ch.sakuraParagraphs },
    gpt: { label: "GPT", paragraphs: ch.gptParagraphs },
    youdao: { label: "有道", paragraphs: ch.youdaoParagraphs },
    baidu: { label: "百度", paragraphs: ch.baiduParagraphs },
  };
  for (const key of getTranslationPriority(orderSetting)) {
    const entry = map[key];
    if (entry && Array.isArray(entry.paragraphs) && entry.paragraphs.length > 0) {
      return entry;
    }
  }
  return null;
}

function renderParagraphLine(rawLine, showImages, isSecondary) {
  const line = String(rawLine == null ? "" : rawLine)
    .replace(ZERO_WIDTH_RE, "")
    .trim();
  if (!line) return null;

  if (line.startsWith("<图片>")) {
    const imgUrl = line.slice(4).trim();
    if (!showImages || !imgUrl) return null;
    const safeUrl = escapeHtml(imgUrl);
    return {
      text: `[插图: ${imgUrl}]`,
      html: `<p><img src="${safeUrl}" alt="章节插图" /></p>`,
    };
  }

  if (line.startsWith("<分割线>")) {
    return {
      text: "────────",
      html: "<hr />",
    };
  }

  const safeText = escapeHtml(line);
  return {
    text: line,
    html: isSecondary
      ? `<p style="opacity:0.72;font-size:0.92em;">${safeText}</p>`
      : `<p>${safeText}</p>`,
  };
}

function formatChapterContent(ch, ctx) {
  const displayMode = String((ctx.settings && ctx.settings.displayMode) || "zh");
  const showImages = !(ctx.settings && ctx.settings.showImages === false);
  const jpParas = Array.isArray(ch.paragraphs) ? ch.paragraphs : [];
  const chosen = pickTranslationParagraphs(ch, ctx.settings && ctx.settings.translationOrder);
  const zhParas = chosen ? chosen.paragraphs : null;

  const textLines = [];
  const htmlParts = [];

  const pushRendered = (rendered) => {
    if (!rendered) return;
    textLines.push(rendered.text);
    htmlParts.push(rendered.html);
  };

  if (displayMode === "jp") {
    for (const line of jpParas) {
      pushRendered(renderParagraphLine(line, showImages, false));
    }
  } else if (!zhParas) {
    pushRendered(renderParagraphLine("【提示】本章暂无中文机翻译文，以下展示日文原文。", false, true));
    for (const line of jpParas) {
      pushRendered(renderParagraphLine(line, showImages, false));
    }
  } else if (displayMode === "zh_jp" || displayMode === "jp_zh") {
    const len = Math.max(zhParas.length, jpParas.length);
    for (let i = 0; i < len; i++) {
      const zhRaw = i < zhParas.length ? String(zhParas[i] || "").trim() : "";
      const jpRaw = i < jpParas.length ? String(jpParas[i] || "").trim() : "";
      if (!zhRaw && !jpRaw) continue;

      if (zhRaw.startsWith("<图片>") || jpRaw.startsWith("<图片>")) {
        pushRendered(renderParagraphLine(zhRaw.startsWith("<图片>") ? zhRaw : jpRaw, showImages, false));
        continue;
      }
      if (zhRaw.startsWith("<分割线>") || jpRaw.startsWith("<分割线>")) {
        pushRendered(renderParagraphLine("<分割线>", showImages, false));
        continue;
      }

      if (displayMode === "jp_zh") {
        if (jpRaw) pushRendered(renderParagraphLine(jpRaw, showImages, true));
        if (zhRaw) pushRendered(renderParagraphLine(zhRaw, showImages, false));
      } else {
        if (zhRaw) pushRendered(renderParagraphLine(zhRaw, showImages, false));
        if (jpRaw) pushRendered(renderParagraphLine(jpRaw, showImages, true));
      }
    }
  } else {
    for (const line of zhParas) {
      pushRendered(renderParagraphLine(line, showImages, false));
    }
  }

  return {
    content: textLines.join("\n\n"),
    rawHtml: htmlParts.join("\n"),
  };
}

export default definePlugin({
  id: "novelia",
  name: "轻小说机翻机器人",
  version: "1.0.0",
  domain: "book",
  baseUrl: DEFAULT_SITE_BASE,
  group: "轻小说 · 机翻",
  description:
    "轻小说机翻机器人（AutoNovel / n.novelia.cc）官方 REST API：支持成为小说家/Kakuyomu/Hameln/Pixiv 等多平台网络小说检索与筛选、排行榜、Sakura/GPT/有道/百度多引擎译文与中日双语对照、账号密码登录（自动续期）及个人收藏与阅读历史",
  checkKeyword: "转生",
  rateLimit: "5/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "最近更新", id: "latest" },
    { title: "热门点击", id: "popular" },
    { title: "Sakura 译文", id: "sakura" },
    { title: "GPT 译文", id: "gpt" },
    { title: "成为小说家 · 日榜", id: "rank:syosetu:daily" },
    { title: "成为小说家 · 周榜", id: "rank:syosetu:weekly" },
    { title: "成为小说家 · 月榜", id: "rank:syosetu:monthly" },
    { title: "成为小说家吧", id: "syosetu" },
    { title: "Kakuyomu", id: "kakuyomu" },
    { title: "Hameln", id: "hameln" },
    { title: "Pixiv", id: "pixiv" },
    { title: "R18 作品（需登录）", id: "r18" },
    { title: "阅读历史（需登录）", id: "history" },
    { title: "我的收藏（需登录）", id: "favored" },
  ],
  filters: [
    {
      key: "provider",
      label: "来源平台",
      type: "select",
      default: "",
      options: [
        { label: "全部平台", value: "" },
        { label: "成为小说家吧", value: "syosetu" },
        { label: "Kakuyomu", value: "kakuyomu" },
        { label: "Hameln", value: "hameln" },
        { label: "Pixiv", value: "pixiv" },
        { label: "Novelup", value: "novelup" },
        { label: "Alphapolis", value: "alphapolis" },
      ],
    },
    {
      key: "type",
      label: "连载状态",
      type: "select",
      default: "0",
      options: [
        { label: "全部状态", value: "0" },
        { label: "连载中", value: "1" },
        { label: "已完结", value: "2" },
        { label: "短篇", value: "3" },
      ],
    },
    {
      key: "translate",
      label: "译文筛选",
      type: "select",
      default: "0",
      options: [
        { label: "全部译文", value: "0" },
        { label: "仅含 GPT", value: "1" },
        { label: "仅含 Sakura", value: "2" },
      ],
    },
    {
      key: "level",
      label: "分级",
      type: "select",
      default: "",
      options: [
        { label: "跟随插件设置", value: "" },
        { label: "一般向", value: "1" },
        { label: "全部（含 R18）", value: "0" },
        { label: "仅 R18", value: "2" },
      ],
    },
    {
      key: "sort",
      label: "排序",
      type: "sort",
      default: "0",
      canAscend: false,
      options: [
        { label: "最近更新", value: "0" },
        { label: "最多点击", value: "1" },
        { label: "相关度", value: "2" },
      ],
    },
  ],
  settings: [
    {
      label: "阅读与译文偏好",
      type: "group",
      description: "控制正文优先采用的机翻引擎、双语排版方式及分级显示策略。",
      items: [
        {
          key: "translationOrder",
          label: "译文引擎优先级",
          type: "select",
          default: "sakura_gpt_youdao",
          options: [
            { label: "Sakura > GPT > 有道 > 百度", value: "sakura_gpt_youdao" },
            { label: "GPT > Sakura > 有道 > 百度", value: "gpt_sakura_youdao" },
            { label: "有道 > Sakura > GPT > 百度", value: "youdao_sakura_gpt" },
            { label: "百度 > Sakura > GPT > 有道", value: "baidu_sakura_gpt" },
          ],
          description: "当首选引擎尚未翻译该章节时自动按顺序回退。",
        },
        {
          key: "displayMode",
          label: "正文语言模式",
          type: "select",
          default: "zh",
          options: [
            { label: "仅显示中文译文", value: "zh" },
            { label: "中上日下（双语对照）", value: "zh_jp" },
            { label: "日上中下（双语对照）", value: "jp_zh" },
            { label: "仅显示日文原文", value: "jp" },
          ],
        },
        {
          key: "showImages",
          label: "显示章节插图",
          type: "switch",
          default: true,
        },
        {
          key: "includeR18",
          label: "默认包含 R18 作品",
          type: "switch",
          default: false,
          description: "开启后，已登录且具备 NSFW 权限的账号将在首页与搜索中同时显示 R18 作品。",
        },
      ],
    },
    {
      label: "服务线路",
      type: "group",
      footer: "切换线路后如遇认证失效，请重新登录账号。",
      items: [
        {
          key: "siteBase",
          label: "站点地址",
          type: "select",
          default: DEFAULT_SITE_BASE,
          options: [
            { label: "官方主站 (n.novelia.cc)", value: "https://n.novelia.cc" },
            { label: "XKVI 镜像 (book.xkvi.top)", value: "https://book.xkvi.top" },
          ],
        },
      ],
    },
  ],
  auth: {
    description:
      "使用轻小说机翻机器人账号（用户名或邮箱 + 密码）登录，支持自动续期令牌、访问 R18 分级内容以及同步个人收藏与阅读历史。",
    refreshes: ["home", "explore", "search", "detail", "toc", "content"],
    password: {
      login(ctx, { username, password }) {
        const user = String(username || "").trim();
        const pass = String(password || "");
        if (!user || !pass) {
          throw new Error("请输入用户名/邮箱与密码");
        }
        const authBase = getAuthBase(ctx);
        const resp = ctx.http.post(`${authBase}/login`, {
          json: {
            app: "n",
            username: user,
            password: pass,
          },
          headers: getRequestHeaders(ctx),
        });
        const tokenText = String(resp.text || "").trim();
        if (!resp.ok || !decodeJwtPayload(ctx, tokenText)) {
          throw new Error(extractErrorText(resp, "登录失败"));
        }
        let refreshToken = extractCookieValueFromHeader(resp.headers, "refresh-token");
        if (!refreshToken) {
          const originMatch = /^(https?:\/\/[^/]+)/i.exec(authBase);
          if (originMatch) {
            refreshToken = String(ctx.cookies.get(originMatch[1], "refresh-token") || "").trim();
          }
        }
        saveTokens(ctx, tokenText, refreshToken, authBase);
        return {
          ok: true,
          profile: buildProfileFromToken(ctx, tokenText),
        };
      },
    },
    getProfile(ctx) {
      let { accessToken, refreshToken } = getStoredTokens(ctx);
      if (!accessToken && !refreshToken) {
        return { loggedIn: false, message: "未登录" };
      }
      if (!accessToken || isJwtExpiringSoon(ctx, accessToken, 30)) {
        if (!refreshToken) {
          clearTokens(ctx);
          return { loggedIn: false, message: "登录已过期，请重新登录" };
        }
        try {
          accessToken = refreshAccessToken(ctx);
        } catch (e) {
          clearTokens(ctx);
          return {
            loggedIn: false,
            message: e instanceof Error ? e.message : "登录状态已失效",
          };
        }
      }
      return buildProfileFromToken(ctx, accessToken);
    },
    logout(ctx) {
      const { refreshToken, authBase } = getStoredTokens(ctx);
      if (refreshToken) {
        try {
          ctx.http.post(`${authBase}/logout`, {
            headers: getRequestHeaders(ctx, {
              Cookie: `refresh-token=${refreshToken}`,
            }),
          });
        } catch {
          // Best-effort remote logout
        }
      }
      clearTokens(ctx);
      return { ok: true };
    },
  },
  resolveUrl(ctx, { url }) {
    const ref = parseNovelRef(url);
    if (!ref) return null;

    const { resp, data } = apiRequest(
      ctx,
      `/novel/${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.novelId)}`
    );
    const title =
      resp.ok && data
        ? String(data.titleZh || data.titleJp || "").trim()
        : `${ref.providerId}/${ref.novelId}`;
    const author =
      resp.ok && data && Array.isArray(data.authors)
        ? data.authors
            .map((a) => String((a && a.name) || "").trim())
            .filter(Boolean)
            .join(" / ") || undefined
        : PROVIDER_LABELS[ref.providerId];
    const bookUrl = buildNovelUrl(ctx, ref.providerId, ref.novelId);

    if (ref.kind === "chapter") {
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: bookUrl,
        chapterUrl: buildChapterUrl(ctx, ref.providerId, ref.novelId, ref.chapterId),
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

    if (hasValidSession(ctx)) {
      try {
        const historyItems = queryReadHistory(ctx, 1, 10);
        if (historyItems.length > 0) {
          sections.push({
            id: "read-history",
            title: "继续阅读",
            subtitle: "账号云端阅读历史",
            style: "scroller",
            moreCategoryId: "history",
            items: historyItems,
          });
        }
      } catch {
        // Non-fatal on home
      }

      try {
        const favItems = queryFavoredWebNovels(ctx, 1, 10);
        if (favItems.length > 0) {
          sections.push({
            id: "favored-web",
            title: "我的收藏",
            subtitle: "云端书架最新动态",
            style: "scroller",
            moreCategoryId: "favored",
            items: favItems,
          });
        }
      } catch {
        // Non-fatal on home
      }
    }

    const latestItems = queryWebNovelList(ctx, { page: 1, pageSize: 6, sort: 0 });
    if (latestItems.length > 0) {
      sections.push({
        id: "latest-banner",
        title: "最近更新",
        subtitle: "各平台最新同步与翻译章节",
        style: "banner",
        moreCategoryId: "latest",
        items: latestItems,
      });
    }

    const popularItems = queryWebNovelList(ctx, { page: 1, pageSize: 12, sort: 1 });
    if (popularItems.length > 0) {
      sections.push({
        id: "popular",
        title: "热门点击",
        subtitle: "站内阅读热度最高作品",
        style: "scroller",
        moreCategoryId: "popular",
        items: popularItems,
      });
    }

    try {
      const rankItems = querySyosetuRank(ctx, "每日", 1).slice(0, 10);
      if (rankItems.length > 0) {
        sections.push({
          id: "syosetu-daily",
          title: "成为小说家 · 每日排行",
          subtitle: "Syosetu 综合日榜",
          style: "list",
          moreCategoryId: "rank:syosetu:daily",
          items: rankItems,
        });
      }
    } catch {
      // Upstream rank fetch is optional
    }

    const sakuraItems = queryWebNovelList(ctx, { page: 1, pageSize: 12, translate: 2, sort: 0 });
    if (sakuraItems.length > 0) {
      sections.push({
        id: "sakura-latest",
        title: "Sakura 译文精选",
        subtitle: "含高质量 Sakura 模型译文",
        style: "scroller",
        moreCategoryId: "sakura",
        items: sakuraItems,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const f = filters || {};
    const kw = String(keyword || "").trim();
    const rawSort = f.sort && typeof f.sort === "object" ? f.sort.value : f.sort;
    const defaultSort = kw ? 2 : 0;
    const sortVal =
      rawSort != null && String(rawSort).trim() !== ""
        ? Number(rawSort)
        : defaultSort;

    return queryWebNovelList(ctx, {
      query: kw,
      page,
      provider: f.provider ? String(f.provider) : "",
      type: f.type != null ? Number(f.type) : 0,
      translate: f.translate != null ? Number(f.translate) : 0,
      level: f.level != null ? String(f.level) : "",
      sort: Number.isFinite(sortVal) ? sortVal : defaultSort,
    });
  },
  explore(ctx, { categoryId, page }) {
    return queryExploreCategory(ctx, categoryId, page, PAGE_SIZE);
  },
  getBookInfo(ctx, { bookUrl }) {
    const ref = parseNovelRef(bookUrl);
    if (!ref) {
      throw new Error(`无法识别的轻小说机翻机器人作品地址: ${bookUrl}`);
    }
    const { resp, data } = apiRequest(
      ctx,
      `/novel/${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.novelId)}`
    );
    if (!resp.ok || !data || typeof data !== "object") {
      throw new Error(extractErrorText(resp, "获取作品详情失败"));
    }

    const titleZh = String(data.titleZh || "").trim();
    const titleJp = String(data.titleJp || "").trim();
    const name = titleZh || titleJp || `${ref.providerId}/${ref.novelId}`;
    const author = Array.isArray(data.authors)
      ? data.authors
          .map((a) => String((a && a.name) || "").trim())
          .filter(Boolean)
          .join(" / ")
      : "";

    const providerLabel = PROVIDER_LABELS[ref.providerId] || ref.providerId;
    const metaLines = [];
    if (titleJp && titleZh && titleJp !== titleZh) metaLines.push(`原名：${titleJp}`);
    metaLines.push(`来源：${providerLabel} (${ref.providerId}/${ref.novelId})`);
    if (data.type) metaLines.push(`状态：${data.type}`);

    const stats = [];
    const wc = formatWordCount(data.totalCharacters);
    if (wc) stats.push(wc);
    if (data.points != null) stats.push(`${data.points} pt`);
    if (data.visited != null) stats.push(`${data.visited} 浏览`);
    const transSummary = formatTranslationSummary({
      total: Array.isArray(data.toc) ? data.toc.filter((x) => x && x.chapterId).length : data.jp,
      jp: data.jp,
      sakura: data.sakura,
      gpt: data.gpt,
      youdao: data.youdao,
      baidu: data.baidu,
    });
    if (transSummary) stats.push(transSummary);
    if (stats.length > 0) metaLines.push(`数据：${stats.join(" · ")}`);

    if (Array.isArray(data.attentions) && data.attentions.length > 0) {
      metaLines.push(`注意：${data.attentions.join(" / ")}`);
    }
    if (Array.isArray(data.keywords) && data.keywords.length > 0) {
      metaLines.push(`标签：${data.keywords.join(" / ")}`);
    }

    const introZh = String(data.introductionZh || "").trim();
    const introJp = String(data.introductionJp || "").trim();
    if (introZh) {
      metaLines.push(`\n${introZh}`);
    } else if (introJp) {
      metaLines.push(`\n${introJp}`);
    }

    const kindParts = [providerLabel];
    if (data.type) kindParts.push(String(data.type));
    if (Array.isArray(data.attentions)) kindParts.push(...data.attentions.map(String));
    if (Array.isArray(data.keywords)) kindParts.push(...data.keywords.slice(0, 5).map(String));

    let lastChapter;
    if (Array.isArray(data.toc)) {
      for (let i = data.toc.length - 1; i >= 0; i--) {
        const entry = data.toc[i];
        if (entry && entry.chapterId) {
          lastChapter = String(entry.titleZh || entry.titleJp || "").trim() || undefined;
          break;
        }
      }
    }

    const normalizedUrl = buildNovelUrl(ctx, ref.providerId, ref.novelId);
    return {
      name,
      author,
      bookUrl: normalizedUrl,
      tocUrl: normalizedUrl,
      intro: metaLines.join("\n"),
      kind: [...new Set(kindParts.filter(Boolean))].join(", ") || undefined,
      lastChapter,
      wordCount: wc,
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const ref = parseNovelRef(tocUrl) || parseNovelRef(book && book.bookUrl);
    if (!ref) {
      throw new Error(`无法解析目录地址: ${tocUrl}`);
    }
    const { resp, data } = apiRequest(
      ctx,
      `/novel/${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.novelId)}`
    );
    if (!resp.ok || !data || !Array.isArray(data.toc)) {
      throw new Error(extractErrorText(resp, "获取章节目录失败"));
    }

    const chapters = [];
    for (const item of data.toc) {
      if (!item) continue;
      const title = String(item.titleZh || item.titleJp || "").trim();
      if (!title) continue;
      if (!item.chapterId) {
        chapters.push({
          title,
          url: "",
          isVolume: true,
        });
      } else {
        chapters.push({
          title,
          url: buildChapterUrl(ctx, ref.providerId, ref.novelId, String(item.chapterId)),
          updateTime: formatUnixDate(item.createAt),
        });
      }
    }
    return chapters;
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const ref = parseNovelRef(chapterUrl);
    if (!ref || ref.kind !== "chapter") {
      throw new Error(`无法识别的章节地址: ${chapterUrl}`);
    }
    const { resp, data } = apiRequest(
      ctx,
      `/novel/${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.novelId)}/chapter/${encodeURIComponent(ref.chapterId)}`
    );
    if (!resp.ok || !data || typeof data !== "object") {
      throw new Error(extractErrorText(resp, "获取章节正文失败"));
    }

    const formatted = formatChapterContent(data, ctx);
    const title = String(
      data.titleZh || data.titleJp || (chapter && chapter.title) || ""
    ).trim();

    return {
      title: title || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
});
