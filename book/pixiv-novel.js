/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://www.pixiv.net";
const STORAGE_PHPSESSID = "pixiv_novel_phpsessid";
const STORAGE_UID = "pixiv_novel_uid";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7",
  Referer: `${BASE_URL}/novel/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DEFAULT_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  Referer: `${BASE_URL}/`,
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

function stripHtml(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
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
  if (raw == null || raw === "") return undefined;
  if (typeof raw === "number" || /^\d{9,13}$/.test(String(raw))) {
    const n = Number(raw);
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms + 8 * 3600 * 1000);
    if (Number.isNaN(d.getTime())) return undefined;
    const pad = (x) => (x < 10 ? "0" : "") + x;
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(raw).trim());
  return m ? m[1] : undefined;
}

function parsePhpSessId(rawInput) {
  const s = String(rawInput || "").trim();
  if (!s) return "";
  const m = /(?:^|[;\s])PHPSESSID=([^;\s]+)/i.exec(s);
  if (m) return m[1].trim();
  if (/^\d+_[A-Za-z0-9_-]{10,}$/.test(s)) return s;
  return "";
}

function extractUidFromSessId(sessId) {
  const m = /^(\d+)_/.exec(String(sessId || "").trim());
  return m ? m[1] : "";
}

function getSession(ctx) {
  let sessId = String(ctx.storage.get(STORAGE_PHPSESSID) || "").trim();
  if (!sessId) {
    sessId = String(ctx.cookies.get(BASE_URL, "PHPSESSID") || "").trim();
  }
  const uid = String(ctx.storage.get(STORAGE_UID) || "").trim() || extractUidFromSessId(sessId);
  return { sessId, uid };
}

function saveSession(ctx, sessId) {
  const clean = parsePhpSessId(sessId);
  if (!clean) return;
  const uid = extractUidFromSessId(clean);
  ctx.storage.set(STORAGE_PHPSESSID, clean);
  if (uid) ctx.storage.set(STORAGE_UID, uid);
  ctx.cookies.set(BASE_URL, `PHPSESSID=${clean}`);
}

function clearSession(ctx) {
  ctx.storage.remove(STORAGE_PHPSESSID);
  ctx.storage.remove(STORAGE_UID);
  ctx.cookies.clear();
}

function buildHeaders(ctx, extra) {
  const { sessId } = getSession(ctx);
  const headers = {
    ...DEFAULT_HEADERS,
    ...(extra || {}),
  };
  if (sessId) {
    headers.Cookie = `PHPSESSID=${sessId}`;
  }
  return headers;
}

function ajaxGet(ctx, path, query) {
  const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
  const resp = ctx.http.get(url, {
    query,
    headers: buildHeaders(ctx),
  });
  let body = null;
  try {
    body = resp.json();
  } catch {
    body = null;
  }
  if (!resp.ok || !body || body.error === true) {
    const msg =
      (body && typeof body.message === "string" && body.message.trim()) ||
      `Pixiv 请求失败 (HTTP ${resp.status})`;
    throw new Error(msg);
  }
  return { resp, body: body.body };
}

function resolveMode(ctx, explicitMode) {
  const { sessId } = getSession(ctx);
  const raw = String(explicitMode || "").trim();
  if (raw === "safe" || raw === "all" || raw === "r18") {
    if (raw === "r18" && !sessId) {
      throw new Error("浏览 Pixiv R18 作品需先在「登录与配置」中导入 PHPSESSID Cookie");
    }
    return raw;
  }
  const includeR18 = Boolean(ctx && ctx.settings && ctx.settings.includeR18);
  return includeR18 && sessId ? "all" : "safe";
}

function pickCoverUrl(item) {
  if (!item || typeof item !== "object") return undefined;
  if (item.cover && item.cover.urls && typeof item.cover.urls === "object") {
    return (
      item.cover.urls["480mw"] ||
      item.cover.urls["240mw"] ||
      item.cover.urls["1200x1200"] ||
      item.cover.urls.original ||
      undefined
    );
  }
  if (typeof item.coverUrl === "string" && item.coverUrl.trim()) return item.coverUrl.trim();
  if (typeof item.url === "string" && item.url.trim()) return item.url.trim();
  return undefined;
}

function mapSeriesThumb(item) {
  const isOneshot = item.isOneshot === true && item.novelId;
  const bookUrl = isOneshot
    ? `${BASE_URL}/novel/show.php?id=${item.novelId}`
    : `${BASE_URL}/novel/series/${item.id}`;
  const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean).slice(0, 6) : [];
  const kindParts = [];
  if (item.xRestrict === 1) kindParts.push("R-18");
  else if (item.xRestrict === 2) kindParts.push("R-18G");
  if (item.isOriginal) kindParts.push("原创");
  if (!isOneshot) kindParts.push(item.isConcluded ? "系列已完结" : "系列连载");
  kindParts.push(...tags);

  const epCount = Number(item.publishedEpisodeCount || item.episodeCount || 0);
  const lastChapter = isOneshot
    ? "单篇完结"
    : epCount > 0
      ? `共 ${epCount} 话`
      : undefined;

  const introParts = [];
  if (item.bookmarkCount != null) introParts.push(`${item.bookmarkCount} 收藏`);
  const updateDate = formatDate(item.latestPublishDateTime || item.updateDateTime || item.createDateTime);
  if (updateDate) introParts.push(`更新：${updateDate}`);
  const caption = stripHtml(item.caption || item.description || "");
  if (caption) introParts.push(`\n${caption}`);

  return {
    name: String(item.title || "").trim(),
    author: item.userName ? String(item.userName).trim() : undefined,
    bookUrl,
    coverUrl: pickCoverUrl(item),
    intro: introParts.join(" · ").replace(" · \n", "\n") || undefined,
    kind: [...new Set(kindParts)].join(", ") || undefined,
    lastChapter,
    wordCount: formatWordCount(item.publishedTextLength || item.textLength || item.textCount),
  };
}

function mapNovelThumb(item) {
  const hasSeries = item.seriesId && String(item.seriesId) !== "0";
  const bookUrl = hasSeries
    ? `${BASE_URL}/novel/series/${item.seriesId}`
    : `${BASE_URL}/novel/show.php?id=${item.id}`;

  const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean).slice(0, 6) : [];
  const kindParts = [];
  if (item.xRestrict === 1) kindParts.push("R-18");
  else if (item.xRestrict === 2) kindParts.push("R-18G");
  if (item.isOriginal) kindParts.push("原创");
  kindParts.push(...tags);

  const introParts = [];
  if (hasSeries && item.seriesTitle) {
    introParts.push(`所属系列：${item.seriesTitle}`);
  }
  if (item.bookmarkCount != null) introParts.push(`${item.bookmarkCount} 收藏`);
  const updateDate = formatDate(item.updateDate || item.createDate);
  if (updateDate) introParts.push(`更新：${updateDate}`);
  const desc = stripHtml(item.description || "");
  if (desc) introParts.push(`\n${desc}`);

  return {
    name: String((hasSeries && item.seriesTitle) || item.title || "").trim(),
    author: item.userName ? String(item.userName).trim() : undefined,
    bookUrl,
    coverUrl: pickCoverUrl(item),
    intro: introParts.join(" · ").replace(" · \n", "\n") || undefined,
    kind: [...new Set(kindParts)].join(", ") || undefined,
    lastChapter: hasSeries ? String(item.title || "").trim() || undefined : "单篇",
    wordCount: formatWordCount(item.textCount || item.characterCount),
  };
}

function fetchTopPayload(ctx) {
  const mode = resolveMode(ctx);
  const { body } = ajaxGet(ctx, "/ajax/top/novel", {
    mode: mode === "r18" ? "r18" : "all",
    lang: "zh",
  });
  const novelMap = {};
  const seriesMap = {};
  if (body && body.thumbnails) {
    if (Array.isArray(body.thumbnails.novel)) {
      for (const n of body.thumbnails.novel) {
        if (n && n.id) novelMap[String(n.id)] = n;
      }
    }
    if (Array.isArray(body.thumbnails.novelSeries)) {
      for (const s of body.thumbnails.novelSeries) {
        if (s && s.id) seriesMap[String(s.id)] = s;
      }
    }
  }
  return { body: body || {}, novelMap, seriesMap };
}

function resolveNovelIds(ids, novelMap, limit) {
  const out = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const id = typeof raw === "object" && raw ? String(raw.id || "") : String(raw || "");
    const item = novelMap[id];
    if (!item || item.isMasked) continue;
    const mapped = mapNovelThumb(item);
    if (!mapped.name || seen.has(mapped.bookUrl)) continue;
    seen.add(mapped.bookUrl);
    out.push(mapped);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function resolveSeriesIds(ids, seriesMap, limit) {
  const out = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const id = String(raw || "");
    const item = seriesMap[id];
    if (!item) continue;
    const mapped = mapSeriesThumb(item);
    if (!mapped.name || seen.has(mapped.bookUrl)) continue;
    seen.add(mapped.bookUrl);
    out.push(mapped);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function querySearch(ctx, params) {
  const kw = String(params.keyword || "").trim();
  if (!kw) return [];
  const p = Math.max(1, Number(params.page || 1));
  const mode = resolveMode(ctx, params.mode);
  const order = String(params.order || "date_d").trim() || "date_d";
  const sMode = String(params.sMode || "s_tag").trim() || "s_tag";
  const gs = ctx.settings && ctx.settings.groupBySeries === false ? 0 : 1;

  const query = {
    word: kw,
    order,
    mode,
    p,
    s_mode: sMode,
    gs,
    lang: "zh",
  };

  let workLang = String(params.workLang || "").trim();
  if (!workLang) {
    workLang = String((ctx.settings && ctx.settings.defaultWorkLang) || "").trim();
  }
  if (workLang && workLang !== "all") {
    query.work_lang = workLang;
  }
  if (params.originalOnly) {
    query.original_only = 1;
  }

  const { body } = ajaxGet(ctx, `/ajax/search/novels/${encodeURIComponent(kw)}`, query);
  const list = (body && body.novel && Array.isArray(body.novel.data) && body.novel.data) || [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || item.isAdContainer || item.isMasked) continue;
    const mapped = gs === 1 && ("isOneshot" in item || "episodeCount" in item)
      ? mapSeriesThumb(item)
      : mapNovelThumb(item);
    if (!mapped.name || seen.has(mapped.bookUrl)) continue;
    seen.add(mapped.bookUrl);
    out.push(mapped);
  }
  return out;
}

function queryBookmarks(ctx, page) {
  const { sessId, uid } = getSession(ctx);
  if (!sessId || !uid) {
    throw new Error("查看我的 Pixiv 小说收藏需先导入 PHPSESSID Cookie 登录");
  }
  const limit = 24;
  const offset = (Math.max(1, Number(page || 1)) - 1) * limit;
  const { body } = ajaxGet(ctx, `/ajax/user/${encodeURIComponent(uid)}/novels/bookmarks`, {
    tag: "",
    offset,
    limit,
    rest: "show",
    lang: "zh",
  });
  const works = (body && Array.isArray(body.works) && body.works) || [];
  return works.filter((w) => w && !w.isMasked).map(mapNovelThumb);
}

function queryFollowLatest(ctx, page) {
  const { sessId } = getSession(ctx);
  if (!sessId) {
    throw new Error("查看关注作者新作需先导入 PHPSESSID Cookie 登录");
  }
  const mode = resolveMode(ctx);
  const { body } = ajaxGet(ctx, "/ajax/follow_latest/novel", {
    p: Math.max(1, Number(page || 1)),
    mode: mode === "r18" ? "r18" : "all",
    lang: "zh",
  });
  const novelMap = {};
  if (body && body.thumbnails && Array.isArray(body.thumbnails.novel)) {
    for (const n of body.thumbnails.novel) {
      if (n && n.id) novelMap[String(n.id)] = n;
    }
  }
  const ids = (body && body.page && Array.isArray(body.page.ids) && body.page.ids) || [];
  return resolveNovelIds(ids, novelMap);
}

function parsePixivRef(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return null;
  let m = /\/novel\/series\/(\d+)/i.exec(s);
  if (m) return { kind: "series", id: m[1] };
  m = /\/novel\/show\.php\?(?:[^#]*&)?id=(\d+)/i.exec(s);
  if (m) return { kind: "novel", id: m[1] };
  m = /\/ajax\/novel\/series\/(\d+)/i.exec(s);
  if (m) return { kind: "series", id: m[1] };
  m = /\/ajax\/novel\/(\d+)/i.exec(s);
  if (m) return { kind: "novel", id: m[1] };
  return null;
}

function fetchSeriesChapters(ctx, seriesId) {
  const chapters = [];
  const limit = 30;
  let lastOrder = 0;

  for (let guard = 0; guard < 40; guard++) {
    const { body } = ajaxGet(ctx, `/ajax/novel/series_content/${encodeURIComponent(seriesId)}`, {
      limit,
      last_order: lastOrder,
      order_by: "asc",
      lang: "zh",
    });
    const list =
      (body && body.page && Array.isArray(body.page.seriesContents) && body.page.seriesContents) ||
      [];
    if (list.length === 0) break;

    for (const item of list) {
      if (!item || !item.id) continue;
      chapters.push({
        title: String(item.title || `第 ${chapters.length + 1} 话`).trim(),
        url: `${BASE_URL}/novel/show.php?id=${item.id}`,
        updateTime: formatDate(item.reuploadTimestamp || item.uploadTimestamp),
      });
    }

    if (list.length < limit) break;
    lastOrder += list.length;
  }

  return chapters;
}

function formatPixivNovelContent(rawContent, embeddedImages, ctx) {
  const showImages = !(ctx.settings && ctx.settings.showImages === false);
  const rubyStyle = String((ctx.settings && ctx.settings.rubyStyle) || "html");
  const imgMap = embeddedImages && typeof embeddedImages === "object" ? embeddedImages : {};

  const lines = String(rawContent || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");

  const textParts = [];
  const htmlParts = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === "[newpage]") {
      textParts.push("────────");
      htmlParts.push("<hr />");
      continue;
    }

    const chHeading = /^\[chapter:(.+)\]$/.exec(line);
    if (chHeading) {
      const heading = chHeading[1].trim();
      textParts.push(`【${heading}】`);
      htmlParts.push(`<h3>${escapeHtml(heading)}</h3>`);
      continue;
    }

    const uploadedImg = /^\[uploadedimage:(\d+)\]$/.exec(line);
    if (uploadedImg) {
      if (!showImages) continue;
      const imgEntry = imgMap[uploadedImg[1]];
      const imgUrl =
        imgEntry &&
        imgEntry.urls &&
        (imgEntry.urls["1200x1200"] || imgEntry.urls.original || imgEntry.urls["600x600"]);
      if (imgUrl) {
        textParts.push(`[插图: ${imgUrl}]`);
        htmlParts.push(`<p><img src="${escapeHtml(imgUrl)}" alt="Pixiv 小说插图" /></p>`);
      }
      continue;
    }

    const pixivImg = /^\[pixivimage:(\d+(?:-\d+)?)\]$/.exec(line);
    if (pixivImg) {
      if (!showImages) continue;
      const illustId = pixivImg[1].split("-")[0];
      textParts.push(`[站内插画: ${BASE_URL}/artworks/${illustId}]`);
      htmlParts.push(
        `<p style="opacity:0.75;">[站内插画：${escapeHtml(`${BASE_URL}/artworks/${illustId}`)}]</p>`
      );
      continue;
    }

    // Inline syntax processing: [[rb:base > ruby]], [[jumpuri:label > url]], [jump:page]
    let plainLine = line
      .replace(/\[\[rb:([^>\]]+?)\s*>\s*([^\]]+?)\]\]/g, (_, base, rt) => {
        if (rubyStyle === "plain") return base.trim();
        return `${base.trim()}(${rt.trim()})`;
      })
      .replace(/\[\[jumpuri:([^>\]]+?)\s*>\s*([^\]]+?)\]\]/g, (_, label) => label.trim())
      .replace(/\[jump:\d+\]/g, "");

    let htmlLine = escapeHtml(line)
      .replace(/\[\[rb:([^&\]>]+?)\s*&gt;\s*([^\]]+?)\]\]/g, (_, base, rt) => {
        const b = base.trim();
        const r = rt.trim();
        if (rubyStyle === "plain") return b;
        if (rubyStyle === "paren") return `${b}(${r})`;
        return `<ruby>${b}<rp>(</rp><rt>${r}</rt><rp>)</rp></ruby>`;
      })
      .replace(/\[\[jumpuri:([^&\]>]+?)\s*&gt;\s*([^\]]+?)\]\]/g, (_, label) => label.trim())
      .replace(/\[jump:\d+\]/g, "");

    textParts.push(plainLine);
    htmlParts.push(`<p>${htmlLine}</p>`);
  }

  return {
    content: textParts.join("\n\n"),
    rawHtml: htmlParts.join("\n"),
  };
}

export default definePlugin({
  id: "pixiv-novel",
  name: "Pixiv 小说",
  version: "1.1.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "轻小说 · 同人",
  description:
    "Pixiv 小说官方 Ajax REST API：支持单篇与系列连载自动展开目录、每日排行/热门系列发现首页、多语言/原创/R18 筛选、Pixiv 专属注音与插图排版，以及 PHPSESSID Cookie 登录同步关注与收藏",
  checkKeyword: "転生",
  rateLimit: "4/1000",
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: [
    { title: "每日排行", id: "ranking:daily" },
    { title: "热门连载系列", id: "popular_series" },
    { title: "男性向热门系列", id: "male_series" },
    { title: "女性向热门系列", id: "female_series" },
    { title: "最新投稿", id: "new" },
    { title: "站内推荐", id: "recommend" },
    { title: "中文小说（最新）", id: "tag:zh" },
    { title: "中文原创小说", id: "tag:zh_original" },
    { title: "关注作者新作（需登录）", id: "follow_latest" },
    { title: "我的收藏（需登录）", id: "bookmarks" },
  ],
  filters: [
    {
      key: "order",
      label: "排序",
      type: "sort",
      default: "date_d",
      canAscend: false,
      options: [
        { label: "最新发布", value: "date_d" },
        { label: "最早发布", value: "date" },
        { label: "按热门（会员）", value: "popular_d" },
      ],
    },
    {
      key: "s_mode",
      label: "匹配模式",
      type: "select",
      default: "s_tag",
      options: [
        { label: "标签部分一致", value: "s_tag" },
        { label: "标签完全一致", value: "s_tag_full" },
        { label: "标题与简介", value: "s_tc" },
      ],
    },
    {
      key: "work_lang",
      label: "作品语言",
      type: "select",
      default: "",
      options: [
        { label: "跟随插件设置", value: "" },
        { label: "全部语言", value: "all" },
        { label: "简体中文", value: "zh-cn" },
        { label: "繁体中文", value: "zh-tw" },
        { label: "日文", value: "ja" },
        { label: "英文", value: "en" },
      ],
    },
    {
      key: "mode",
      label: "分级",
      type: "select",
      default: "",
      options: [
        { label: "跟随插件设置", value: "" },
        { label: "全年龄", value: "safe" },
        { label: "全部（含 R18）", value: "all" },
        { label: "仅 R18（需登录）", value: "r18" },
      ],
    },
    {
      key: "original_only",
      label: "仅原创作品",
      type: "check",
      default: false,
    },
  ],
  settings: [
    {
      label: "检索与内容偏好",
      type: "group",
      items: [
        {
          key: "defaultWorkLang",
          label: "默认搜索语言",
          type: "select",
          default: "",
          options: [
            { label: "全部语言", value: "" },
            { label: "简体中文", value: "zh-cn" },
            { label: "繁体中文", value: "zh-tw" },
            { label: "日文", value: "ja" },
            { label: "英文", value: "en" },
          ],
        },
        {
          key: "groupBySeries",
          label: "按系列聚合搜索结果",
          type: "switch",
          default: true,
        },
        {
          key: "includeR18",
          label: "默认包含 R18 作品",
          type: "switch",
          default: false,
          description: "需先导入有效的 PHPSESSID 并在 Pixiv 网页设置中开启 R-18 显示。",
        },
      ],
    },
    {
      label: "阅读排版",
      type: "group",
      items: [
        {
          key: "showImages",
          label: "显示正文插图",
          type: "switch",
          default: true,
        },
        {
          key: "rubyStyle",
          label: "注音（Ruby）显示",
          type: "select",
          default: "html",
          options: [
            { label: "保留 Ruby 上标", value: "html" },
            { label: "括号标注 汉字(注音)", value: "paren" },
            { label: "隐藏注音", value: "plain" },
          ],
        },
      ],
    },
  ],
  auth: {
    description:
      "Pixiv 网页登录启用了图形验证，请从已登录的浏览器中复制 PHPSESSID Cookie 导入，用于解锁 R18 作品、关注新作与个人小说收藏。",
    cookieHint: "PHPSESSID=12345678_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    refreshes: ["home", "explore", "search", "detail", "toc", "content"],
    cookie: {
      hint: "PHPSESSID=12345678_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      login(ctx, { cookie }) {
        const sessId = parsePhpSessId(cookie);
        const uid = extractUidFromSessId(sessId);
        if (!sessId || !uid) {
          throw new Error("未识别到有效的 PHPSESSID，请粘贴形如 PHPSESSID=数字_随机串 的 Cookie");
        }
        saveSession(ctx, sessId);
        try {
          // Verify authenticated endpoint
          ajaxGet(ctx, `/ajax/user/${encodeURIComponent(uid)}/novels/bookmarks`, {
            tag: "",
            offset: 0,
            limit: 1,
            rest: "show",
            lang: "zh",
          });
          const { body: user } = ajaxGet(ctx, `/ajax/user/${encodeURIComponent(uid)}`, {
            full: 1,
            lang: "zh",
          });
          return {
            ok: true,
            profile: {
              loggedIn: true,
              userId: String(user.userId || uid),
              nickname: String(user.name || uid),
              avatarUrl: user.imageBig || user.image || undefined,
              vipLabel: user.premium ? "Pixiv Premium" : "普通会员",
            },
          };
        } catch (e) {
          clearSession(ctx);
          throw new Error(
            `PHPSESSID 验证失败，可能已过期：${e instanceof Error ? e.message : String(e)}`
          );
        }
      },
    },
    getProfile(ctx) {
      const { sessId, uid } = getSession(ctx);
      if (!sessId || !uid) {
        return { loggedIn: false, message: "未登录" };
      }
      try {
        ajaxGet(ctx, `/ajax/user/${encodeURIComponent(uid)}/novels/bookmarks`, {
          tag: "",
          offset: 0,
          limit: 1,
          rest: "show",
          lang: "zh",
        });
        const { body: user } = ajaxGet(ctx, `/ajax/user/${encodeURIComponent(uid)}`, {
          full: 1,
          lang: "zh",
        });
        return {
          loggedIn: true,
          userId: String(user.userId || uid),
          nickname: String(user.name || uid),
          avatarUrl: user.imageBig || user.image || undefined,
          vipLabel: user.premium ? "Pixiv Premium" : "普通会员",
        };
      } catch (e) {
        clearSession(ctx);
        return {
          loggedIn: false,
          message: e instanceof Error ? e.message : "登录态已失效",
        };
      }
    },
    logout(ctx) {
      clearSession(ctx);
      return { ok: true };
    },
  },
  resolveUrl(ctx, { url }) {
    const ref = parsePixivRef(url);
    if (!ref) return null;

    if (ref.kind === "series") {
      const { body } = ajaxGet(ctx, `/ajax/novel/series/${encodeURIComponent(ref.id)}`, {
        lang: "zh",
      });
      const bookUrl = `${BASE_URL}/novel/series/${ref.id}`;
      return {
        kind: "item",
        bookUrl,
        tocUrl: bookUrl,
        title: String(body.title || "").trim(),
        author: body.userName ? String(body.userName).trim() : undefined,
        coverUrl: pickCoverUrl(body),
      };
    }

    const { body } = ajaxGet(ctx, `/ajax/novel/${encodeURIComponent(ref.id)}`, { lang: "zh" });
    const seriesId = body.seriesNavData && body.seriesNavData.seriesId;
    const bookUrl = seriesId
      ? `${BASE_URL}/novel/series/${seriesId}`
      : `${BASE_URL}/novel/show.php?id=${ref.id}`;
    return {
      kind: "chapter",
      bookUrl,
      tocUrl: bookUrl,
      chapterUrl: `${BASE_URL}/novel/show.php?id=${ref.id}`,
      title: String((body.seriesNavData && body.seriesNavData.title) || body.title || "").trim(),
      author: body.userName ? String(body.userName).trim() : undefined,
      coverUrl: pickCoverUrl(body),
    };
  },
  getHome(ctx) {
    /** @type {import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").BookSearchItem>[]} */
    const sections = [];
    const { sessId } = getSession(ctx);

    if (sessId) {
      try {
        const bookmarks = queryBookmarks(ctx, 1).slice(0, 10);
        if (bookmarks.length > 0) {
          sections.push({
            id: "my-bookmarks",
            title: "我的收藏",
            subtitle: "Pixiv 个人书签",
            style: "scroller",
            moreCategoryId: "bookmarks",
            items: bookmarks,
          });
        }
      } catch {
        // Non-fatal
      }

      try {
        const followItems = queryFollowLatest(ctx, 1).slice(0, 10);
        if (followItems.length > 0) {
          sections.push({
            id: "follow-latest",
            title: "关注新作",
            subtitle: "已关注作者最新连载",
            style: "scroller",
            moreCategoryId: "follow_latest",
            items: followItems,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    const { body, novelMap, seriesMap } = fetchTopPayload(ctx);
    const page = body.page || {};

    const rankIds = (page.ranking && page.ranking.items) || [];
    const rankItems = resolveNovelIds(rankIds, novelMap, 8);
    if (rankItems.length > 0) {
      sections.push({
        id: "daily-ranking",
        title: "每日小说排行",
        subtitle: page.ranking && page.ranking.date ? `榜单日期：${page.ranking.date}` : "Pixiv 人气日榜",
        style: "banner",
        moreCategoryId: "ranking:daily",
        items: rankItems,
      });
    }

    const popularSeries = resolveSeriesIds(page.popularSeriesIds, seriesMap, 10);
    if (popularSeries.length > 0) {
      sections.push({
        id: "popular-series",
        title: "热门连载系列",
        subtitle: "高人气多章节作品",
        style: "scroller",
        moreCategoryId: "popular_series",
        items: popularSeries,
      });
    }

    const newNovels = resolveNovelIds(page.newNovels, novelMap, 12);
    if (newNovels.length > 0) {
      sections.push({
        id: "new-novels",
        title: "最新投稿",
        subtitle: "全站最新发布的轻小说与同人",
        style: "scroller",
        moreCategoryId: "new",
        items: newNovels,
      });
    }

    const recIds = (page.recommend && page.recommend.ids) || page.editorRecommend || [];
    const recItems = resolveNovelIds(recIds, novelMap, 10);
    if (recItems.length > 0) {
      sections.push({
        id: "recommend",
        title: "站内推荐",
        subtitle: "精选小说推荐",
        style: "list",
        moreCategoryId: "recommend",
        items: recItems,
      });
    }

    return sections;
  },
  search(ctx, { keyword, page, filters }) {
    const f = filters || {};
    const rawOrder = f.order && typeof f.order === "object" ? f.order.value : f.order;
    return querySearch(ctx, {
      keyword,
      page,
      order: rawOrder ? String(rawOrder) : "date_d",
      sMode: f.s_mode ? String(f.s_mode) : "s_tag",
      workLang: f.work_lang ? String(f.work_lang) : "",
      mode: f.mode ? String(f.mode) : "",
      originalOnly: f.original_only === true || f.original_only === "include",
    });
  },
  explore(ctx, { categoryId, page }) {
    const cat = String(categoryId || "ranking:daily").trim();
    const p = Math.max(1, Number(page || 1));

    if (cat === "bookmarks") return queryBookmarks(ctx, p);
    if (cat === "follow_latest") return queryFollowLatest(ctx, p);
    if (cat === "tag:zh") {
      return querySearch(ctx, { keyword: "中文", page: p, workLang: "zh-cn" });
    }
    if (cat === "tag:zh_original") {
      return querySearch(ctx, { keyword: "原创", page: p, workLang: "zh-cn", originalOnly: true });
    }

    if (p > 1) return [];
    const { body, novelMap, seriesMap } = fetchTopPayload(ctx);
    const pg = body.page || {};

    switch (cat) {
      case "ranking:daily":
        return resolveNovelIds((pg.ranking && pg.ranking.items) || [], novelMap);
      case "popular_series":
        return resolveSeriesIds(pg.popularSeriesIds || [], seriesMap);
      case "male_series":
        return resolveSeriesIds(pg.malePopularSeriesIds || [], seriesMap);
      case "female_series":
        return resolveSeriesIds(pg.femalePopularSeriesIds || [], seriesMap);
      case "new":
        return resolveNovelIds(pg.newNovels || [], novelMap);
      case "recommend":
        return resolveNovelIds((pg.recommend && pg.recommend.ids) || pg.editorRecommend || [], novelMap);
      default:
        return resolveNovelIds((pg.ranking && pg.ranking.items) || [], novelMap);
    }
  },
  getBookInfo(ctx, { bookUrl }) {
    const ref = parsePixivRef(bookUrl);
    if (!ref) {
      throw new Error(`无法识别的 Pixiv 小说地址: ${bookUrl}`);
    }

    if (ref.kind === "series") {
      const { body: s } = ajaxGet(ctx, `/ajax/novel/series/${encodeURIComponent(ref.id)}`, {
        lang: "zh",
      });
      const tags = Array.isArray(s.tags) ? s.tags.filter(Boolean) : [];
      const wc = formatWordCount(s.publishedTotalCharacterCount || s.totalCharacterCount);
      const meta = [];
      meta.push(`状态：${s.isConcluded ? "已完结" : "连载中"}`);
      const stats = [];
      if (wc) stats.push(wc);
      if (s.publishedContentCount != null) stats.push(`${s.publishedContentCount} 话`);
      if (stats.length > 0) meta.push(`数据：${stats.join(" · ")}`);
      if (tags.length > 0) meta.push(`标签：${tags.join(" / ")}`);
      const caption = stripHtml(s.caption || "");
      if (caption) meta.push(`\n${caption}`);

      const normalized = `${BASE_URL}/novel/series/${ref.id}`;
      return {
        name: String(s.title || "").trim(),
        author: s.userName ? String(s.userName).trim() : "",
        bookUrl: normalized,
        tocUrl: normalized,
        coverUrl: pickCoverUrl(s),
        intro: meta.join("\n"),
        kind: [s.isOriginal ? "原创" : "", s.isConcluded ? "已完结" : "连载中", ...tags.slice(0, 6)]
          .filter(Boolean)
          .join(", ") || undefined,
        lastChapter: s.publishedContentCount ? `共 ${s.publishedContentCount} 话` : undefined,
        wordCount: wc,
      };
    }

    const { body: n } = ajaxGet(ctx, `/ajax/novel/${encodeURIComponent(ref.id)}`, { lang: "zh" });
    const seriesId = n.seriesNavData && n.seriesNavData.seriesId;
    if (seriesId) {
      return this.getBookInfo(ctx, {
        bookUrl: `${BASE_URL}/novel/series/${seriesId}`,
        book: {},
      });
    }

    const tags =
      n.tags && Array.isArray(n.tags.tags)
        ? n.tags.tags.map((t) => String((t && t.tag) || "").trim()).filter(Boolean)
        : [];
    const wc = formatWordCount(n.characterCount);
    const meta = [];
    const stats = [];
    if (wc) stats.push(wc);
    if (n.viewCount != null) stats.push(`${n.viewCount} 阅读`);
    if (n.bookmarkCount != null) stats.push(`${n.bookmarkCount} 收藏`);
    if (n.likeCount != null) stats.push(`${n.likeCount} 点赞`);
    if (stats.length > 0) meta.push(`数据：${stats.join(" · ")}`);
    const date = formatDate(n.uploadDate || n.createDate);
    if (date) meta.push(`发布日期：${date}`);
    if (tags.length > 0) meta.push(`标签：${tags.join(" / ")}`);
    const desc = stripHtml(n.description || "");
    if (desc) meta.push(`\n${desc}`);

    const normalized = `${BASE_URL}/novel/show.php?id=${ref.id}`;
    return {
      name: String(n.title || "").trim(),
      author: n.userName ? String(n.userName).trim() : "",
      bookUrl: normalized,
      tocUrl: normalized,
      coverUrl: pickCoverUrl(n),
      intro: meta.join("\n"),
      kind: [n.isOriginal ? "原创" : "", ...tags.slice(0, 6)].filter(Boolean).join(", ") || undefined,
      lastChapter: "单篇完结",
      wordCount: wc,
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const ref = parsePixivRef(tocUrl) || parsePixivRef(book && book.bookUrl);
    if (!ref) {
      throw new Error(`无法解析 Pixiv 小说目录地址: ${tocUrl}`);
    }
    if (ref.kind === "series") {
      return fetchSeriesChapters(ctx, ref.id);
    }

    const { body: n } = ajaxGet(ctx, `/ajax/novel/${encodeURIComponent(ref.id)}`, { lang: "zh" });
    if (n.seriesNavData && n.seriesNavData.seriesId) {
      return fetchSeriesChapters(ctx, String(n.seriesNavData.seriesId));
    }
    return [
      {
        title: String(n.title || "正文").trim(),
        url: `${BASE_URL}/novel/show.php?id=${ref.id}`,
        updateTime: formatDate(n.uploadDate || n.createDate),
      },
    ];
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const ref = parsePixivRef(chapterUrl);
    if (!ref || ref.kind !== "novel") {
      throw new Error(`无法识别的 Pixiv 章节地址: ${chapterUrl}`);
    }
    const { body: n } = ajaxGet(ctx, `/ajax/novel/${encodeURIComponent(ref.id)}`, { lang: "zh" });
    if (!n || typeof n.content !== "string") {
      throw new Error("未获取到 Pixiv 小说正文，该作品可能为私密或 R18 限制内容（请先导入 PHPSESSID 登录）");
    }

    const formatted = formatPixivNovelContent(n.content, n.textEmbeddedImages, ctx);
    const title = String(n.title || (chapter && chapter.title) || "").trim();
    return {
      title: title || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
  getComments(ctx, { targetId, detailUrl, bookUrl, chapterUrl, page }) {
    let ref = parsePixivRef(chapterUrl) || parsePixivRef(detailUrl || bookUrl || targetId);
    if (!ref) return { items: [], total: 0, hasMore: false };
    let novelId = "";
    if (ref.kind === "novel") {
      novelId = ref.id;
    } else if (ref.kind === "series") {
      const eps = fetchSeriesChapters(ctx, ref.id);
      const firstRef = eps.length > 0 ? parsePixivRef(eps[0].url) : null;
      if (firstRef && firstRef.kind === "novel") novelId = firstRef.id;
    }
    if (!novelId) return { items: [], total: 0, hasMore: false };

    const pn = Math.max(1, Number(page || 1));
    const limit = 20;
    const offset = (pn - 1) * limit;
    const { body } = ajaxGet(ctx, "/ajax/novels/comments/roots", {
      novel_id: novelId,
      offset,
      limit,
      lang: "zh",
    });
    const list = Array.isArray(body && body.comments) ? body.comments : [];
    const items = list
      .map((c, idx) => {
        const text = String((c && c.comment) || "").trim();
        if (!text) return null;
        return {
          id: String((c && c.id) || `px-${offset + idx}`),
          author: String((c && c.userName) || "Pixiv 用户").trim(),
          avatarUrl: c && c.img ? String(c.img) : undefined,
          content: text,
          createdAt: c && c.commentDate ? String(c.commentDate) : undefined,
          likes: 0,
          replyCount: c && c.hasReplies ? 1 : 0,
        };
      })
      .filter(Boolean);
    return {
      items,
      hasMore: Boolean(body && body.hasNext),
    };
  },
});
