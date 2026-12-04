/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://www.bilibili.com";
const API_BASE = "https://api.bilibili.com";
const PASSPORT_BASE = "https://passport.bilibili.com";
const COOKIE_ORIGIN = "https://bilibili.com";
const PAGE_SIZE = 20;

const STORAGE_WBI_KEY = "bili_wbi_mixin_v1";
const STORAGE_BUVID_KEY = "bili_buvid_v1";
const STORAGE_DYN_OFFSETS = "bili_dynamic_offsets_v1";
const WBI_TTL_MS = 4 * 60 * 60 * 1000;

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const DEFAULT_HEADERS = {
  "User-Agent": DESKTOP_UA,
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: `${BASE_URL}/`,
};

const MEDIA_HEADERS = {
  "User-Agent": DESKTOP_UA,
  Referer: `${BASE_URL}/`,
};

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

const PUBLIC_CATEGORIES = [
  { id: "popular", title: "热门视频" },
  { id: "rcmd", title: "推荐视频" },
  { id: "rank:0", title: "全站排行" },
  { id: "precious", title: "入站必刷" },
  { id: "pgc:1", title: "番剧排行" },
  { id: "pgc:4", title: "国创排行" },
  { id: "pgc:2", title: "电影排行" },
  { id: "pgc:3", title: "纪录片排行" },
  { id: "pgc:5", title: "电视剧排行" },
  { id: "rank:1", title: "动画排行" },
  { id: "rank:3", title: "音乐排行" },
  { id: "rank:4", title: "游戏排行" },
  { id: "rank:36", title: "知识排行" },
  { id: "rank:188", title: "科技排行" },
  { id: "rank:129", title: "舞蹈排行" },
  { id: "rank:160", title: "生活排行" },
  { id: "rank:211", title: "美食排行" },
  { id: "rank:119", title: "鬼畜排行" },
  { id: "rank:181", title: "影视排行" },
  { id: "rank:5", title: "娱乐排行" },
];

const LOGIN_CATEGORIES = [
  { id: "dynamic", title: "关注动态" },
  { id: "toview", title: "稍后再看" },
  { id: "history", title: "观看历史" },
];

const SEARCH_TIDS_OPTIONS = [
  { label: "全部分区", value: "0" },
  { label: "动画", value: "1" },
  { label: "番剧", value: "13" },
  { label: "国创", value: "167" },
  { label: "音乐", value: "3" },
  { label: "舞蹈", value: "129" },
  { label: "游戏", value: "4" },
  { label: "知识", value: "36" },
  { label: "科技", value: "188" },
  { label: "运动", value: "234" },
  { label: "汽车", value: "223" },
  { label: "生活", value: "160" },
  { label: "美食", value: "211" },
  { label: "动物圈", value: "217" },
  { label: "鬼畜", value: "119" },
  { label: "时尚", value: "155" },
  { label: "娱乐", value: "5" },
  { label: "影视", value: "181" },
];

function nonEmpty(val) {
  const s = val == null ? "" : String(val).trim();
  return s || undefined;
}

function normalizeHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return undefined;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("http://")) return `https://${s.slice(7)}`;
  if (s.startsWith("https://")) return s;
  if (s.startsWith("/")) return `${BASE_URL}${s}`;
  return s;
}

function stripHtml(raw) {
  if (raw == null) return "";
  return String(raw)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function formatCount(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, "")}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  return String(Math.floor(n));
}

function formatDuration(raw) {
  if (raw == null || raw === "") return "";
  if (typeof raw === "string" && raw.includes(":")) {
    const parts = raw
      .trim()
      .split(":")
      .map((x) => Number(x));
    if (parts.every((x) => Number.isFinite(x) && x >= 0)) {
      return parts
        .map((x, idx) => (idx === 0 ? String(x) : x < 10 ? `0${x}` : String(x)))
        .join(":");
    }
    return raw.trim();
  }
  const total = Math.floor(Number(raw));
  if (!Number.isFinite(total) || total <= 0) return "";
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (x) => (x < 10 ? `0${x}` : String(x));
  if (hours > 0) return `${hours}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

function formatYear(ts) {
  if (ts == null || ts === "") return undefined;
  const str = String(ts).trim();
  const isoMatch = /^(\d{4})[-/]/.exec(str);
  if (isoMatch) return isoMatch[1];
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms + 8 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return undefined;
  return String(d.getUTCFullYear());
}

function parseQueryParams(rawUrl) {
  const out = {};
  const str = String(rawUrl || "");
  const qIdx = str.indexOf("?");
  if (qIdx < 0) return out;
  const hashIdx = str.indexOf("#", qIdx);
  const qs = hashIdx >= 0 ? str.slice(qIdx + 1, hashIdx) : str.slice(qIdx + 1);
  for (const part of qs.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : "";
    let k = rawKey;
    let v = rawVal;
    try {
      k = decodeURIComponent(rawKey.replace(/\+/g, " "));
    } catch {
      // keep raw key
    }
    try {
      v = decodeURIComponent(rawVal.replace(/\+/g, " "));
    } catch {
      // keep raw value
    }
    if (k) out[k] = v;
  }
  return out;
}

function buildQueryString(params) {
  const parts = [];
  for (const key of Object.keys(params || {})) {
    const val = params[key];
    if (val === undefined || val === null || val === "") continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
  }
  return parts.join("&");
}

function extractHostAndPort(rawUrl) {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(rawUrl || "").trim());
  if (!m) return { host: "", port: "" };
  const auth = m[1].toLowerCase();
  const atIdx = auth.lastIndexOf("@");
  const hostPort = atIdx >= 0 ? auth.slice(atIdx + 1) : auth;
  const colon = hostPort.lastIndexOf(":");
  if (colon > 0 && hostPort.indexOf("]") < colon) {
    return { host: hostPort.slice(0, colon), port: hostPort.slice(colon + 1) };
  }
  return { host: hostPort, port: "" };
}

function getAllBiliCookies(ctx) {
  const merged = Object.assign(
    {},
    ctx.cookies.getAll(COOKIE_ORIGIN),
    ctx.cookies.getAll(BASE_URL),
    ctx.cookies.getAll(API_BASE)
  );
  return merged;
}

function hasSession(ctx) {
  const jar = getAllBiliCookies(ctx);
  return Boolean(jar.SESSDATA && String(jar.SESSDATA).trim());
}

function setBiliCookiePairs(ctx, pairs) {
  const parts = [];
  for (const key of Object.keys(pairs)) {
    const val = pairs[key];
    if (val != null && String(val).trim() !== "") {
      parts.push(`${key}=${String(val).trim()}`);
    }
  }
  if (parts.length === 0) return;
  const header = parts.join("; ");
  ctx.cookies.set(COOKIE_ORIGIN, header);
}

function ensureBuvid(ctx, forceRefresh = false) {
  if (!forceRefresh) {
    const jar = getAllBiliCookies(ctx);
    if (jar.buvid3 && jar.buvid4) {
      return;
    }
    const cached = ctx.storage.getJson(STORAGE_BUVID_KEY);
    if (cached && cached.b_3 && cached.b_4) {
      setBiliCookiePairs(ctx, {
        buvid3: cached.b_3,
        buvid4: cached.b_4,
      });
      return;
    }
  }
  try {
    const resp = ctx.http.get(`${API_BASE}/x/frontend/finger/spi`, {
      headers: DEFAULT_HEADERS,
    });
    if (resp.ok) {
      const json = resp.json();
      const d = json && json.data;
      if (d && d.b_3) {
        ctx.storage.setJson(STORAGE_BUVID_KEY, {
          b_3: d.b_3,
          b_4: d.b_4 || "",
        });
        setBiliCookiePairs(ctx, {
          buvid3: d.b_3,
          buvid4: d.b_4 || "",
        });
      }
    }
  } catch {
    // Best-effort fingerprint fetch; continue even if SPI fails.
  }
}

function extractWbiKeyFromUrl(url) {
  const s = String(url || "").trim();
  const slash = s.lastIndexOf("/");
  const file = slash >= 0 ? s.slice(slash + 1) : s;
  const dot = file.indexOf(".");
  return dot >= 0 ? file.slice(0, dot) : file;
}

function deriveMixinKey(imgUrl, subUrl) {
  const orig = extractWbiKeyFromUrl(imgUrl) + extractWbiKeyFromUrl(subUrl);
  if (orig.length < 64) return "";
  let out = "";
  for (let i = 0; i < MIXIN_KEY_ENC_TAB.length && out.length < 32; i++) {
    const idx = MIXIN_KEY_ENC_TAB[i];
    if (idx < orig.length) {
      out += orig[idx];
    }
  }
  return out;
}

function cacheWbiFromNavData(ctx, navData) {
  const wbi = navData && navData.wbi_img;
  if (!wbi || !wbi.img_url || !wbi.sub_url) return "";
  const mixinKey = deriveMixinKey(wbi.img_url, wbi.sub_url);
  if (mixinKey.length === 32) {
    ctx.storage.setJson(STORAGE_WBI_KEY, {
      mixinKey,
      fetchedAt: Date.now(),
    });
  }
  return mixinKey;
}

function getWbiMixinKey(ctx, forceRefresh = false) {
  if (!forceRefresh) {
    const cached = ctx.storage.getJson(STORAGE_WBI_KEY);
    if (
      cached &&
      typeof cached.mixinKey === "string" &&
      cached.mixinKey.length === 32 &&
      Date.now() - Number(cached.fetchedAt || 0) < WBI_TTL_MS
    ) {
      return cached.mixinKey;
    }
  }
  const resp = ctx.http.get(`${API_BASE}/x/web-interface/nav`, {
    headers: DEFAULT_HEADERS,
  });
  let json = null;
  try {
    json = resp.json();
  } catch {
    json = null;
  }
  const key = cacheWbiFromNavData(ctx, json && json.data);
  if (!key) {
    throw new Error("获取哔哩哔哩 WBI 签名密钥失败，请稍后重试");
  }
  return key;
}

function buildWbiSignedQuery(ctx, params, forceRefresh = false) {
  const mixinKey = getWbiMixinKey(ctx, forceRefresh);
  const full = Object.assign({}, params || {}, {
    wts: String(Math.floor(Date.now() / 1000)),
  });
  const keys = Object.keys(full).sort();
  const pairs = [];
  for (const key of keys) {
    const rawVal = full[key];
    if (rawVal === undefined || rawVal === null) continue;
    const cleanVal = String(rawVal).replace(/[!'()*]/g, "");
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(cleanVal)}`);
  }
  const qs = pairs.join("&");
  const wRid = ctx.crypto.md5(qs + mixinKey);
  return `${qs}&w_rid=${wRid}`;
}

function formatBiliApiError(code, message) {
  const msg = String(message || "").trim();
  if (code === -101) return "请先登录哔哩哔哩账号";
  if (code === -352) return "触发哔哩哔哩风控校验（-352），请登录账号或稍后重试";
  if (code === -404) return "视频或剧集不存在，或因版权/地区限制不可访问";
  if (code === -412) return "请求被哔哩哔哩临时限制（-412），请稍后再试";
  if (code === -10403) return msg || "该内容受地区限制或需要大会员权限";
  if (code === 62002) return "该视频已失效或不可见";
  if (code === 62004) return "该视频正在审核中";
  return msg ? `哔哩哔哩接口错误（${code}）：${msg}` : `哔哩哔哩接口错误（${code}）`;
}

function biliApiGet(ctx, pathOrUrl, params, options) {
  const opts = options || {};
  const useWbi = Boolean(opts.wbi);
  const needBuvid = opts.needBuvid !== false;
  const allowNullCode = Boolean(opts.allowErrorCode);
  const baseUrl = pathOrUrl.startsWith("http") ? pathOrUrl : `${API_BASE}${pathOrUrl}`;

  if (needBuvid) {
    ensureBuvid(ctx, false);
  }

  const reqHeaders = opts.headers
    ? Object.assign({}, DEFAULT_HEADERS, opts.headers)
    : DEFAULT_HEADERS;

  const doRequest = (forceRefreshWbi) => {
    let url = baseUrl;
    if (useWbi) {
      const qs = buildWbiSignedQuery(ctx, params || {}, forceRefreshWbi);
      url = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${qs}`;
    } else if (params && Object.keys(params).length > 0) {
      const qs = buildQueryString(params);
      if (qs) url = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${qs}`;
    }
    const resp = ctx.http.get(url, { headers: reqHeaders });
    if (resp.status === 0) {
      throw new Error("无法连接哔哩哔哩服务器，请检查网络或代理设置");
    }
    if (resp.status === 412) {
      throw new Error("请求被哔哩哔哩风控拦截（HTTP 412），请登录账号或稍后再试");
    }
    let json = null;
    try {
      json = resp.json();
    } catch {
      json = null;
    }
    if (!json || typeof json !== "object") {
      throw new Error(`哔哩哔哩返回了无法解析的响应（HTTP ${resp.status}）`);
    }
    return json;
  };

  let json = doRequest(false);
  let code = Number(json.code == null ? 0 : json.code);
  if ((code === -352 || code === -403) && useWbi && !opts.noRetry) {
    ensureBuvid(ctx, true);
    json = doRequest(true);
    code = Number(json.code == null ? 0 : json.code);
  }
  if (!allowNullCode && code !== 0) {
    throw new Error(formatBiliApiError(code, json.message || json.msg));
  }
  return json;
}

function fetchProfile(ctx) {
  const resp = ctx.http.get(`${API_BASE}/x/web-interface/nav`, {
    headers: DEFAULT_HEADERS,
  });
  let json = null;
  try {
    json = resp.json();
  } catch {
    json = null;
  }
  const d = json && json.data;
  if (d) {
    cacheWbiFromNavData(ctx, d);
  }
  if (!d || !d.isLogin || !d.mid) {
    return {
      loggedIn: false,
      message: "未登录（可扫码或导入 Cookie 解锁 1080P、个性化推荐与个人片单）",
    };
  }
  const level = d.level_info && d.level_info.current_level != null ? `Lv.${d.level_info.current_level}` : "";
  const vipText =
    d.vipStatus === 1 && d.vip_label && d.vip_label.text
      ? String(d.vip_label.text).trim()
      : d.vipStatus === 1
        ? "大会员"
        : "";
  const vipLabel = [vipText, level].filter(Boolean).join(" · ") || undefined;
  return {
    loggedIn: true,
    userId: String(d.mid),
    nickname: String(d.uname || d.mid),
    avatarUrl: normalizeHttpsUrl(d.face),
    vipLabel,
    message: `已登录：${d.uname || d.mid}`,
  };
}

function mapUgcVideoSummary(v) {
  if (!v || typeof v !== "object") return null;
  const bvid = nonEmpty(v.bvid);
  const aid = v.aid != null && Number(v.aid) > 0 ? String(v.aid) : undefined;
  const vodId = bvid || (aid ? `av${aid}` : undefined);
  const title = stripHtml(v.title);
  if (!vodId || !title) return null;

  const ownerName =
    nonEmpty(v.owner && v.owner.name) ||
    nonEmpty(v.author) ||
    nonEmpty(v.up_name);
  const stat = v.stat || {};
  const viewCount = formatCount(stat.view != null ? stat.view : v.play);
  const durationText = formatDuration(v.duration);
  const remarkParts = [];
  if (durationText) remarkParts.push(durationText);
  if (viewCount) remarkParts.push(`${viewCount}播放`);
  if (ownerName) remarkParts.push(ownerName);

  const rcmdReason =
    (v.rcmd_reason && typeof v.rcmd_reason === "object" && nonEmpty(v.rcmd_reason.content)) ||
    (typeof v.rcmd_reason === "string" ? nonEmpty(v.rcmd_reason) : undefined);

  return {
    vodId,
    title,
    detailUrl: `${BASE_URL}/video/${encodeURIComponent(vodId)}`,
    coverUrl: normalizeHttpsUrl(v.pic || v.cover),
    remarks: remarkParts.join(" · ") || undefined,
    year: formatYear(v.pubdate || v.ctime || v.create),
    area: ownerName,
    typeName: nonEmpty(v.tname || v.typename || rcmdReason),
  };
}

function mapPgcSummary(item) {
  if (!item || typeof item !== "object") return null;
  const seasonId = item.season_id != null && Number(item.season_id) > 0 ? String(item.season_id) : "";
  const mediaId = item.media_id != null && Number(item.media_id) > 0 ? String(item.media_id) : "";
  const vodId = seasonId ? `ss${seasonId}` : mediaId ? `md${mediaId}` : "";
  const title = stripHtml(item.title);
  if (!vodId || !title) return null;

  const detailUrl = seasonId
    ? `${BASE_URL}/bangumi/play/ss${seasonId}`
    : `${BASE_URL}/bangumi/media/md${mediaId}`;

  const score =
    (item.media_score && item.media_score.score) ||
    (item.rating && item.rating.score) ||
    item.score;
  const indexShow =
    nonEmpty(item.new_ep && item.new_ep.index_show) ||
    nonEmpty(item.index_show) ||
    nonEmpty(item.badge);
  const statView = formatCount(item.stat && item.stat.view);
  const remarkParts = [];
  if (score && Number(score) > 0) remarkParts.push(`${score}分`);
  if (indexShow) remarkParts.push(indexShow);
  else if (statView) remarkParts.push(`${statView}播放`);

  return {
    vodId,
    title,
    detailUrl,
    coverUrl: normalizeHttpsUrl(item.cover || item.pic || item.ss_horizontal_cover),
    coverAspect: "3:4",
    remarks: remarkParts.join(" · ") || undefined,
    year: formatYear(item.pubtime || item.publish_time),
    area: nonEmpty(item.areas),
    typeName: nonEmpty(item.season_type_name || item.styles),
  };
}

function slicePage(items, page, pageSize) {
  const pg = Math.max(1, Number(page || 1));
  const size = Math.max(1, Number(pageSize || PAGE_SIZE));
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const start = (pg - 1) * size;
  return {
    items: items.slice(start, start + size),
    total,
    pageCount,
  };
}

function fetchPopularVideos(ctx, page, size) {
  const pg = Math.max(1, Number(page || 1));
  const ps = Math.max(1, Math.min(50, Number(size || PAGE_SIZE)));
  const json = biliApiGet(ctx, "/x/web-interface/popular", { pn: pg, ps }, { wbi: false });
  const data = json.data || {};
  const list = Array.isArray(data.list) ? data.list : [];
  const items = list.map(mapUgcVideoSummary).filter(Boolean);
  const hasMore = data.no_more === false || (data.no_more == null && items.length >= ps);
  return {
    items,
    pageCount: hasMore ? pg + 1 : pg,
  };
}

function fetchRcmdVideos(ctx, page, size) {
  const pg = Math.max(1, Number(page || 1));
  const ps = Math.max(1, Math.min(30, Number(size || PAGE_SIZE)));
  const json = biliApiGet(
    ctx,
    "/x/web-interface/wbi/index/top/feed/rcmd",
    {
      ps,
      fresh_idx: pg,
      fresh_idx_1h: pg,
      fresh_type: 3,
      feed_version: "V8",
    },
    { wbi: true }
  );
  const list = (json.data && Array.isArray(json.data.item) && json.data.item) || [];
  const items = list
    .filter((it) => it && (it.bvid || it.id))
    .map((it) => {
      const copy = Object.assign({}, it);
      if (!copy.aid && copy.id) copy.aid = copy.id;
      return mapUgcVideoSummary(copy);
    })
    .filter(Boolean);
  return {
    items,
    pageCount: items.length > 0 ? pg + 1 : pg,
  };
}

function fetchRankingVideos(ctx, rid, page = 1) {
  const numRid = Number(rid || 0);
  try {
    const json = biliApiGet(
      ctx,
      "/x/web-interface/ranking/v2",
      { rid: numRid, type: "all", web_location: "333.934" },
      {
        wbi: true,
        headers: { Referer: `${BASE_URL}/v/popular/rank/all` },
      }
    );
    const list = (json.data && Array.isArray(json.data.list) && json.data.list) || [];
    if (list.length > 0) {
      return slicePage(list.map(mapUgcVideoSummary).filter(Boolean), page, PAGE_SIZE);
    }
  } catch {
    // Fall back to non-WBI region/popular endpoints if ranking/v2 hits risk control.
  }

  if (numRid > 0) {
    if (page === 1) {
      try {
        const reg = biliApiGet(
          ctx,
          "/x/web-interface/ranking/region",
          { rid: numRid, day: 3, original: 0 },
          { wbi: false }
        );
        const list = Array.isArray(reg.data) ? reg.data : [];
        if (list.length > 0) {
          return slicePage(list.map(mapUgcVideoSummary).filter(Boolean), 1, PAGE_SIZE);
        }
      } catch {
        // Fall through to newlist.
      }
    }
    const nl = biliApiGet(
      ctx,
      "/x/web-interface/newlist",
      { rid: numRid, pn: Math.max(1, Number(page || 1)), ps: PAGE_SIZE },
      { wbi: false }
    );
    const archives = (nl.data && Array.isArray(nl.data.archives) && nl.data.archives) || [];
    const total = Number(nl.data && nl.data.page && nl.data.page.count) || archives.length;
    return {
      items: archives.map(mapUgcVideoSummary).filter(Boolean),
      total,
      pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    };
  }

  return fetchPopularVideos(ctx, page, PAGE_SIZE);
}

function fetchPreciousVideos(ctx) {
  const json = biliApiGet(ctx, "/x/web-interface/popular/precious", {}, { wbi: false });
  const list = (json.data && Array.isArray(json.data.list) && json.data.list) || [];
  return list.map(mapUgcVideoSummary).filter(Boolean);
}

function fetchPgcRanking(ctx, seasonType) {
  const json = biliApiGet(
    ctx,
    "/pgc/web/rank/list",
    { day: 3, season_type: Number(seasonType || 1) },
    { wbi: false }
  );
  const root = json.result || json.data || {};
  const list = Array.isArray(root.list) ? root.list : [];
  return list.map(mapPgcSummary).filter(Boolean);
}

function fetchToviewVideos(ctx) {
  if (!hasSession(ctx)) {
    throw new Error("请先登录哔哩哔哩账号以查看稍后再看");
  }
  const json = biliApiGet(ctx, "/x/v2/history/toview", {}, { wbi: false });
  const list = (json.data && Array.isArray(json.data.list) && json.data.list) || [];
  return list.map(mapUgcVideoSummary).filter(Boolean);
}

function fetchHistoryVideos(ctx, page) {
  if (!hasSession(ctx)) {
    throw new Error("请先登录哔哩哔哩账号以查看观看历史");
  }
  const pg = Math.max(1, Number(page || 1));
  const json = biliApiGet(
    ctx,
    "/x/v2/history",
    { pn: pg, ps: PAGE_SIZE },
    { wbi: false }
  );
  const list = Array.isArray(json.data) ? json.data : [];
  const items = list.map(mapUgcVideoSummary).filter(Boolean);
  return {
    items,
    pageCount: items.length >= PAGE_SIZE ? pg + 1 : pg,
  };
}

function fetchDynamicVideos(ctx, page) {
  if (!hasSession(ctx)) {
    throw new Error("请先登录哔哩哔哩账号以查看关注动态视频");
  }
  const pg = Math.max(1, Number(page || 1));
  const offsets = ctx.storage.getJson(STORAGE_DYN_OFFSETS) || {};
  const params = { type: "video", page: pg };
  if (pg > 1 && offsets[String(pg)]) {
    params.offset = String(offsets[String(pg)]);
  }
  const json = biliApiGet(ctx, "/x/polymer/web-dynamic/v1/feed/all", params, { wbi: false });
  const data = json.data || {};
  if (data.offset) {
    const nextMap = pg === 1 ? {} : Object.assign({}, offsets);
    nextMap[String(pg + 1)] = String(data.offset);
    ctx.storage.setJson(STORAGE_DYN_OFFSETS, nextMap);
  }
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = [];
  for (const entry of rawItems) {
    const modules = entry && entry.modules;
    const major = modules && modules.module_dynamic && modules.module_dynamic.major;
    const archive = major && major.archive;
    if (!archive || (!archive.bvid && !archive.aid)) continue;
    const author = modules && modules.module_author;
    const stat = archive.stat || {};
    const durationText = nonEmpty(archive.duration_text);
    const playText = nonEmpty(stat.play);
    const upName = nonEmpty(author && author.name);
    const remarkParts = [];
    if (durationText) remarkParts.push(durationText);
    if (playText) remarkParts.push(`${playText}播放`);
    if (upName) remarkParts.push(upName);
    const vodId = nonEmpty(archive.bvid) || `av${archive.aid}`;
    items.push({
      vodId,
      title: stripHtml(archive.title),
      detailUrl: `${BASE_URL}/video/${encodeURIComponent(vodId)}`,
      coverUrl: normalizeHttpsUrl(archive.cover),
      remarks: remarkParts.join(" · ") || undefined,
      year: formatYear(author && author.pub_ts),
      area: upName,
      typeName: nonEmpty(archive.badge && archive.badge.text) || "动态视频",
    });
  }
  return {
    items,
    pageCount: data.has_more ? pg + 1 : pg,
  };
}

function parseBiliTarget(rawInput) {
  const s = String(rawInput || "").trim();
  if (!s) return null;
  const bv = /\b(BV[0-9A-Za-z]{10})\b/.exec(s);
  if (bv) {
    const qp = parseQueryParams(s);
    return {
      kind: "ugc",
      bvid: bv[1],
      page: qp.p ? Math.max(1, Number(qp.p) || 1) : undefined,
      cid: qp.cid && /^\d+$/.test(qp.cid) ? Number(qp.cid) : undefined,
    };
  }
  const av = /(?:\/video\/|\b)av(\d+)\b/i.exec(s);
  if (av) {
    const qp = parseQueryParams(s);
    return {
      kind: "ugc",
      aid: Number(av[1]),
      page: qp.p ? Math.max(1, Number(qp.p) || 1) : undefined,
      cid: qp.cid && /^\d+$/.test(qp.cid) ? Number(qp.cid) : undefined,
    };
  }
  const ep = /(?:\/bangumi\/play\/|\b)ep(\d+)\b/i.exec(s);
  if (ep) {
    const qp = parseQueryParams(s);
    return {
      kind: "pgc",
      epId: Number(ep[1]),
      seasonId: qp.ss_id && /^\d+$/.test(qp.ss_id) ? Number(qp.ss_id) : undefined,
      cid: qp.cid && /^\d+$/.test(qp.cid) ? Number(qp.cid) : undefined,
    };
  }
  const ss = /(?:\/bangumi\/play\/|\b)ss(\d+)\b/i.exec(s);
  if (ss) {
    return { kind: "pgc", seasonId: Number(ss[1]) };
  }
  const md = /(?:\/bangumi\/media\/|\b)md(\d+)\b/i.exec(s);
  if (md) {
    return { kind: "pgc", mediaId: Number(md[1]) };
  }
  return null;
}

function resolveSeasonIdFromMediaId(ctx, mediaId) {
  const json = biliApiGet(
    ctx,
    "/pgc/review/user",
    { media_id: Number(mediaId) },
    { wbi: false }
  );
  const media = json.result && json.result.media;
  if (!media || !media.season_id) {
    throw new Error(`未能根据 md${mediaId} 找到对应的番剧或影视`);
  }
  return Number(media.season_id);
}

function fetchUgcDetail(ctx, target) {
  const params = target.bvid ? { bvid: target.bvid } : { aid: target.aid };
  const json = biliApiGet(ctx, "/x/web-interface/view", params, { wbi: false });
  const d = json.data;
  if (!d || !d.bvid) {
    throw new Error("未获取到视频详情");
  }
  const bvid = String(d.bvid);
  const pages = Array.isArray(d.pages) && d.pages.length > 0 ? d.pages : [];
  const pageEpisodes =
    pages.length > 0
      ? pages.map((p, idx) => {
          const pNum = p.page != null ? Number(p.page) : idx + 1;
          const partName = stripHtml(p.part);
          const dur = formatDuration(p.duration);
          const label =
            pages.length > 1
              ? `P${pNum} ${partName || `第${pNum}P`}${dur ? ` (${dur})` : ""}`
              : partName && partName !== stripHtml(d.title)
                ? `${partName}${dur ? ` (${dur})` : ""}`
                : `正片${dur ? ` (${dur})` : ""}`;
          return {
            name: label,
            playUrl: `${BASE_URL}/video/${encodeURIComponent(bvid)}?p=${pNum}&cid=${p.cid}`,
          };
        })
      : [
          {
            name: "正片",
            playUrl: `${BASE_URL}/video/${encodeURIComponent(bvid)}${d.cid ? `?cid=${d.cid}` : ""}`,
          },
        ];

  const playGroups = [
    {
      name: pages.length > 1 ? `分P列表 (${pages.length})` : "默认播放",
      episodes: pageEpisodes,
    },
  ];

  const includeSeason = ctx.settings.includeUgcSeason !== false;
  if (includeSeason && d.ugc_season && Array.isArray(d.ugc_season.sections)) {
    const seasonTitle = stripHtml(d.ugc_season.title);
    for (const sec of d.ugc_season.sections) {
      const eps = Array.isArray(sec.episodes) ? sec.episodes : [];
      if (eps.length === 0) continue;
      const mapped = eps
        .filter((e) => e && (e.bvid || e.aid) && e.cid)
        .map((e, idx) => {
          const epBv = e.bvid || `av${e.aid}`;
          const epDur = formatDuration(e.arc && e.arc.duration);
          const epTitle = stripHtml(e.title) || `第${idx + 1}集`;
          return {
            name: `${epTitle}${epDur ? ` (${epDur})` : ""}`,
            playUrl: `${BASE_URL}/video/${encodeURIComponent(epBv)}?cid=${e.cid}`,
          };
        });
      if (mapped.length > 0) {
        const secName = stripHtml(sec.title);
        const groupName =
          secName && secName !== "正片"
            ? `合集 · ${secName}`
            : seasonTitle
              ? `合集 · ${seasonTitle}`
              : "UP主合集";
        playGroups.push({ name: groupName, episodes: mapped });
      }
    }
  }

  const stat = d.stat || {};
  const remarkParts = [];
  const dur = formatDuration(d.duration);
  if (dur) remarkParts.push(dur);
  const views = formatCount(stat.view);
  if (views) remarkParts.push(`${views}播放`);
  const dm = formatCount(stat.danmaku);
  if (dm) remarkParts.push(`${dm}弹幕`);
  const likes = formatCount(stat.like);
  if (likes) remarkParts.push(`${likes}点赞`);

  const staffNames = Array.isArray(d.staff)
    ? d.staff
        .map((s) => (s && s.name ? (s.title ? `${s.name}(${s.title})` : s.name) : ""))
        .filter(Boolean)
    : [];
  const upName = nonEmpty(d.owner && d.owner.name);

  return {
    id: bvid,
    title: stripHtml(d.title) || bvid,
    coverUrl: normalizeHttpsUrl(d.pic),
    intro: nonEmpty(d.desc) || nonEmpty(d.dynamic),
    year: formatYear(d.pubdate || d.ctime),
    area: nonEmpty(d.tname),
    director: upName,
    actors: staffNames.length > 0 ? staffNames.join(" / ") : undefined,
    remarks: remarkParts.join(" · ") || undefined,
    playGroups,
  };
}

function formatPgcEpisodeLabel(ep, idx) {
  const title = stripHtml(ep.title);
  const longTitle = stripHtml(ep.long_title);
  const badge = nonEmpty(ep.badge);
  let base = "";
  if (title && longTitle && longTitle !== title) {
    base = /^\d+(?:\.\d+)?$/.test(title) ? `第${title}话 ${longTitle}` : `${title} ${longTitle}`;
  } else if (title) {
    base = /^\d+(?:\.\d+)?$/.test(title) ? `第${title}话` : title;
  } else if (longTitle) {
    base = longTitle;
  } else {
    base = `第${idx + 1}集`;
  }
  return badge ? `${base} [${badge}]` : base;
}

function fetchPgcDetail(ctx, target) {
  let seasonId = target.seasonId;
  if (!seasonId && target.mediaId) {
    seasonId = resolveSeasonIdFromMediaId(ctx, target.mediaId);
  }
  const params = seasonId ? { season_id: seasonId } : { ep_id: target.epId };
  const json = biliApiGet(ctx, "/pgc/view/web/season", params, { wbi: false });
  const r = json.result;
  if (!r || !r.season_id) {
    throw new Error("未获取到番剧/影视详情");
  }
  const ssId = String(r.season_id);
  const playGroups = [];

  const mainEps = Array.isArray(r.episodes) ? r.episodes : [];
  if (mainEps.length > 0) {
    playGroups.push({
      name: "正片",
      episodes: mainEps
        .filter((ep) => ep && ep.id)
        .map((ep, idx) => ({
          name: formatPgcEpisodeLabel(ep, idx),
          playUrl: `${BASE_URL}/bangumi/play/ep${ep.id}?cid=${ep.cid || ""}&ss_id=${ssId}`,
        })),
    });
  }

  const extraSections = Array.isArray(r.section) ? r.section : [];
  for (const sec of extraSections) {
    const secEps = Array.isArray(sec.episodes) ? sec.episodes : [];
    if (secEps.length === 0) continue;
    const mapped = secEps
      .filter((ep) => ep && ep.id)
      .map((ep, idx) => ({
        name: formatPgcEpisodeLabel(ep, idx),
        playUrl: `${BASE_URL}/bangumi/play/ep${ep.id}?cid=${ep.cid || ""}&ss_id=${ssId}`,
      }));
    if (mapped.length > 0) {
      playGroups.push({
        name: stripHtml(sec.title) || "花絮/相关",
        episodes: mapped,
      });
    }
  }

  const areas = Array.isArray(r.areas)
    ? r.areas.map((a) => a && a.name).filter(Boolean).join(" / ")
    : undefined;
  const remarkParts = [];
  if (r.rating && r.rating.score) remarkParts.push(`${r.rating.score}分`);
  if (r.new_ep && r.new_ep.desc) remarkParts.push(String(r.new_ep.desc).trim());
  const statViews = formatCount(r.stat && r.stat.views);
  if (statViews) remarkParts.push(`${statViews}播放`);

  let year;
  if (r.publish && r.publish.pub_time) {
    const m = /^(\d{4})/.exec(String(r.publish.pub_time));
    if (m) year = m[1];
  }

  return {
    id: `ss${ssId}`,
    title: stripHtml(r.title || r.season_title) || `ss${ssId}`,
    coverUrl: normalizeHttpsUrl(r.cover),
    coverAspect: "3:4",
    intro: nonEmpty(r.evaluate),
    year,
    area: areas || undefined,
    actors: nonEmpty(r.actors),
    director: nonEmpty(r.staff),
    remarks: remarkParts.join(" · ") || undefined,
    playGroups,
  };
}

function isPcdnCandidate(rawUrl) {
  const { host, port } = extractHostAndPort(rawUrl);
  if (!host) return true;
  if (port && port !== "443" && port !== "80") return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":")) return true;
  if (
    host.includes("mcdn.bilivideo") ||
    host.includes(".szbdyd.com") ||
    host.includes(".mountaintoys.cn") ||
    host.includes(".pcdn.") ||
    host.includes("xy") && host.endsWith("xycdn.com")
  ) {
    return true;
  }
  return false;
}

function scoreStreamUrl(rawUrl, avoidPcdn) {
  const s = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(s)) return -1000;
  const { host, port } = extractHostAndPort(s);
  let score = 0;
  if (s.startsWith("https://")) score += 20;
  if (!port || port === "443") score += 20;
  if (host.startsWith("upos-") && host.endsWith(".bilivideo.com")) score += 60;
  else if (host.endsWith(".bilivideo.com")) score += 45;
  else if (host.endsWith(".akamaized.net")) score += 40;
  else if (host.endsWith(".hdslb.com")) score += 30;
  if (avoidPcdn && isPcdnCandidate(s)) score -= 120;
  return score;
}

function pickBestDurlStream(durlList, avoidPcdn) {
  if (!Array.isArray(durlList) || durlList.length === 0) return null;
  const first = durlList[0];
  if (!first || typeof first !== "object") return null;
  const candidates = [];
  if (first.url) candidates.push(String(first.url));
  if (Array.isArray(first.backup_url)) {
    for (const u of first.backup_url) {
      if (u) candidates.push(String(u));
    }
  }
  if (Array.isArray(first.backupUrl)) {
    for (const u of first.backupUrl) {
      if (u) candidates.push(String(u));
    }
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestScore = scoreStreamUrl(best, avoidPcdn);
  for (let i = 1; i < candidates.length; i++) {
    const sc = scoreStreamUrl(candidates[i], avoidPcdn);
    if (sc > bestScore) {
      best = candidates[i];
      bestScore = sc;
    }
  }
  return {
    url: best,
    isPcdn: isPcdnCandidate(best),
  };
}

function isMp4Format(fmt, url) {
  const f = String(fmt || "").toLowerCase();
  if (f.includes("mp4")) return true;
  if (f.includes("flv")) return false;
  return /\.mp4(?:\?|$)/i.test(String(url || ""));
}

const BILI_MP4_QUALITY_LABELS = {
  80: "1080P 高清",
  64: "720P 高清",
  32: "480P 清晰",
  16: "360P 流畅",
};

function parseRequestedQn(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === "auto") return null;
  if (s === "80" || s === "1080" || s === "1080p") return 80;
  if (s === "64" || s === "720" || s === "720p") return 64;
  if (s === "32" || s === "480" || s === "480p") return 32;
  if (s === "16" || s === "360" || s === "360p") return 16;
  const n = Number(s);
  return n === 80 || n === 64 || n === 32 || n === 16 ? n : null;
}

function getPreferredQn(ctx) {
  const pref = parseRequestedQn(ctx.settings.preferredQuality);
  if (pref) return pref;
  return hasSession(ctx) ? 80 : 64;
}

function buildBiliQualities(payloads, actualQn, loggedIn) {
  const maxQn = loggedIn ? 80 : 64;
  const labelMap = Object.assign({}, BILI_MP4_QUALITY_LABELS);
  const qSet = new Set();

  for (const payload of payloads) {
    if (!payload || typeof payload !== "object") continue;
    const acceptQ = Array.isArray(payload.accept_quality) ? payload.accept_quality : [];
    const acceptD = Array.isArray(payload.accept_description) ? payload.accept_description : [];
    for (let i = 0; i < acceptQ.length; i += 1) {
      const q = Number(acceptQ[i]);
      const desc = nonEmpty(acceptD[i]);
      if (q > 0 && desc) {
        labelMap[q] = desc;
      }
      if (q > 0 && q <= maxQn && BILI_MP4_QUALITY_LABELS[q]) {
        qSet.add(q);
      }
    }
  }
  if (actualQn > 0 && BILI_MP4_QUALITY_LABELS[actualQn]) {
    qSet.add(actualQn);
  }
  if (qSet.size === 0) {
    if (loggedIn) qSet.add(80);
    qSet.add(64);
    qSet.add(32);
    qSet.add(16);
  }
  return Array.from(qSet)
    .sort((a, b) => b - a)
    .map((q) => ({
      id: String(q),
      label: labelMap[q] || `${q}`,
    }));
}

/** @returns {import("../types/plugin-sdk.d.ts").VideoPlayResult} */
function resolveUgcPlayInfo(ctx, target, requestedQuality) {
  let bvid = target.bvid;
  let aid = target.aid;
  let cid = target.cid;

  if (!cid || !bvid) {
    const viewParams = bvid ? { bvid } : { aid };
    const viewJson = biliApiGet(ctx, "/x/web-interface/view", viewParams, { wbi: false });
    const vd = viewJson.data;
    if (!vd) throw new Error("未能获取视频分P信息");
    bvid = vd.bvid || bvid;
    aid = vd.aid || aid;
    const pages = Array.isArray(vd.pages) ? vd.pages : [];
    const targetPage = target.page || 1;
    const matched = pages.find((p) => Number(p.page) === targetPage) || pages[0];
    cid = (matched && matched.cid) || vd.cid;
  }

  if (!cid) {
    throw new Error("未能确定视频 cid，无法获取播放地址");
  }

  const loggedIn = hasSession(ctx);
  const explicitQn = parseRequestedQn(requestedQuality);
  const qn = explicitQn || getPreferredQn(ctx);
  const avoidPcdn = ctx.settings.avoidPcdn !== false;
  const baseParams = Object.assign(
    bvid ? { bvid } : { aid },
    { cid, qn, fnval: 1, fnver: 0, fourk: 0 }
  );

  // 1. HTML5 MP4 mode: guaranteed muxed MP4 and official CDN
  let html5Pick = null;
  let html5Quality = 0;
  let html5Payload = null;
  try {
    const h5 = biliApiGet(
      ctx,
      "/x/player/wbi/playurl",
      Object.assign({}, baseParams, {
        platform: "html5",
        high_quality: qn >= 64 ? 1 : 0,
      }),
      { wbi: true }
    );
    const d = h5.data || {};
    html5Payload = d;
    const pick = pickBestDurlStream(d.durl, avoidPcdn);
    if (pick && isMp4Format(d.format, pick.url)) {
      html5Pick = pick;
      html5Quality = Number(d.quality || 0);
    }
  } catch {
    // Fall through to standard fnval=1 attempt below.
  }

  const desiredMinQn = loggedIn ? qn : Math.min(qn, 64);
  const html5MatchesDesired = explicitQn
    ? html5Quality === explicitQn
    : html5Quality >= desiredMinQn;

  if (html5Pick && (!avoidPcdn || !html5Pick.isPcdn) && html5MatchesDesired) {
    const activeQn = html5Quality || qn;
    return {
      streamUrl: html5Pick.url,
      streamType: "mp4",
      quality: String(activeQn),
      qualities: buildBiliQualities([html5Payload], activeQn, loggedIn),
    };
  }

  // 2. Fallback / exact-quality check: standard WBI fnval=1
  let stdPayload = null;
  try {
    const std = biliApiGet(
      ctx,
      "/x/player/wbi/playurl",
      Object.assign({}, baseParams, loggedIn ? {} : { try_look: 1 }),
      { wbi: true }
    );
    const d = std.data || {};
    stdPayload = d;
    const pick = pickBestDurlStream(d.durl, avoidPcdn);
    const stdQuality = Number(d.quality || 0);
    if (pick && isMp4Format(d.format, pick.url)) {
      const preferStd = explicitQn
        ? !html5Pick ||
          Math.abs(stdQuality - explicitQn) < Math.abs(html5Quality - explicitQn) ||
          (stdQuality === html5Quality && avoidPcdn && html5Pick.isPcdn && !pick.isPcdn)
        : !html5Pick ||
          (avoidPcdn && html5Pick.isPcdn && !pick.isPcdn) ||
          (stdQuality > html5Quality && (!avoidPcdn || !pick.isPcdn));
      if (preferStd) {
        const activeQn = stdQuality || qn;
        return {
          streamUrl: pick.url,
          streamType: "mp4",
          quality: String(activeQn),
          qualities: buildBiliQualities([stdPayload, html5Payload], activeQn, loggedIn),
        };
      }
    }
  } catch {
    // Ignore if we already have an HTML5 fallback.
  }

  if (html5Pick) {
    const activeQn = html5Quality || qn;
    return {
      streamUrl: html5Pick.url,
      streamType: "mp4",
      quality: String(activeQn),
      qualities: buildBiliQualities([html5Payload, stdPayload], activeQn, loggedIn),
    };
  }
  throw new Error("未能获取到可播放的 MP4 视频流（该视频可能需要登录或受权限限制）");
}

/** @returns {import("../types/plugin-sdk.d.ts").VideoPlayResult} */
function resolvePgcPlayInfo(ctx, target, requestedQuality) {
  let epId = target.epId;
  let cid = target.cid;

  if (!epId) {
    const seasonId = target.seasonId || (target.mediaId ? resolveSeasonIdFromMediaId(ctx, target.mediaId) : 0);
    if (!seasonId) throw new Error("缺少番剧/影视剧集编号");
    const view = biliApiGet(ctx, "/pgc/view/web/season", { season_id: seasonId }, { wbi: false });
    const eps = (view.result && view.result.episodes) || [];
    if (eps.length === 0) throw new Error("该番剧/影视暂无可播放剧集");
    epId = eps[0].id;
    cid = eps[0].cid;
  }

  const loggedIn = hasSession(ctx);
  const explicitQn = parseRequestedQn(requestedQuality);
  const qn = explicitQn || getPreferredQn(ctx);
  const avoidPcdn = ctx.settings.avoidPcdn !== false;
  const baseParams = {
    ep_id: epId,
    qn,
    fnval: 1,
    fnver: 0,
    fourk: 0,
  };
  if (cid) baseParams.cid = cid;

  let lastErr = null;
  let best = null;
  const payloads = [];
  const attempts =
    explicitQn && explicitQn < 64
      ? [baseParams, Object.assign({}, baseParams, { platform: "html5", high_quality: 0 })]
      : [Object.assign({}, baseParams, { platform: "html5", high_quality: 1 }), baseParams];
  for (const params of attempts) {
    try {
      const json = biliApiGet(ctx, "/pgc/player/web/playurl", params, { wbi: false });
      const res = json.result || json.data || {};
      payloads.push(res);
      const pick = pickBestDurlStream(res.durl, avoidPcdn);
      if (pick && isMp4Format(res.format, pick.url)) {
        const resQn = Number(res.quality || qn);
        if (!best || (explicitQn && resQn === explicitQn && best.qn !== explicitQn)) {
          best = { pick, res, qn: resQn };
        }
        if (!explicitQn || resQn === explicitQn) {
          break;
        }
      }
    } catch (e) {
      lastErr = e;
    }
  }

  if (best) {
    if (best.res.is_preview === 1) {
      ctx.toast("当前仅可试看该剧集片段，完整观看需登录大会员账号");
    }
    return {
      streamUrl: best.pick.url,
      streamType: "mp4",
      quality: String(best.qn || qn),
      qualities: buildBiliQualities(payloads, best.qn || qn, loggedIn),
    };
  }

  if (lastErr) throw lastErr;
  throw new Error("未能获取到该番剧/影视的可播放 MP4 视频流（可能需要大会员或受地区版权限制）");
}

function searchDirectTarget(ctx, keyword) {
  const target = parseBiliTarget(keyword);
  if (!target) return null;
  try {
    if (target.kind === "ugc") {
      const detail = fetchUgcDetail(ctx, target);
      return [
        {
          vodId: detail.id,
          title: detail.title,
          detailUrl: `${BASE_URL}/video/${encodeURIComponent(detail.id)}`,
          coverUrl: detail.coverUrl,
          remarks: detail.remarks,
          year: detail.year,
          area: detail.director || detail.area,
          typeName: detail.area,
        },
      ];
    }
    const detail = fetchPgcDetail(ctx, target);
    return [
      {
        vodId: detail.id,
        title: detail.title,
        detailUrl: `${BASE_URL}/bangumi/play/${encodeURIComponent(detail.id)}`,
        coverUrl: detail.coverUrl,
        coverAspect: detail.coverAspect || "3:4",
        remarks: detail.remarks,
        year: detail.year,
        area: detail.area,
        typeName: "番剧/影视",
      },
    ];
  } catch {
    return null;
  }
}

function resolveBiliOidAndCid(ctx, rawInputs) {
  let target = null;
  for (const raw of rawInputs) {
    if (!raw) continue;
    const parsed = parseBiliTarget(raw);
    if (parsed) {
      target = parsed;
      break;
    }
  }
  if (!target) return { aid: null, cid: null };

  if (target.kind === "ugc") {
    let aid = target.aid || null;
    let cid = target.cid || null;
    if (!aid || !cid) {
      const viewParams = target.bvid ? { bvid: target.bvid } : { aid: target.aid };
      const viewJson = biliApiGet(ctx, "/x/web-interface/view", viewParams, { wbi: false });
      const vd = (viewJson && viewJson.data) || {};
      aid = aid || vd.aid || null;
      const pages = Array.isArray(vd.pages) ? vd.pages : [];
      const targetPage = target.page || 1;
      const matched = pages.find((p) => Number(p.page) === targetPage) || pages[0];
      cid = cid || (matched && matched.cid) || vd.cid || null;
    }
    return { aid: aid ? String(aid) : null, cid: cid ? String(cid) : null };
  }

  // PGC (bangumi / movie)
  const params = target.epId
    ? { ep_id: target.epId }
    : target.seasonId
      ? { season_id: target.seasonId }
      : null;
  if (!params) return { aid: null, cid: null };
  const pgcJson = biliApiGet(ctx, "/pgc/view/web/season", params, { wbi: false });
  const r = (pgcJson && pgcJson.result) || {};
  const eps = Array.isArray(r.episodes) ? r.episodes : [];
  const ep =
    (target.epId ? eps.find((e) => String(e.id) === String(target.epId)) : null) || eps[0] || null;
  return {
    aid: ep && ep.aid ? String(ep.aid) : null,
    cid: ep && ep.cid ? String(ep.cid) : null,
  };
}

function mapBiliReplyItem(r) {
  if (!r || typeof r !== "object") return null;
  const msg = nonEmpty(r.content && r.content.message);
  if (!msg) return null;
  const member = r.member || {};
  const loc = nonEmpty(r.reply_control && r.reply_control.location);
  const subReplies = Array.isArray(r.replies)
    ? r.replies
        .map((sub) => {
          const sm = nonEmpty(sub && sub.content && sub.content.message);
          if (!sm) return null;
          const subMember = (sub && sub.member) || {};
          return {
            id: String(sub.rpid_str || sub.rpid || ""),
            author: nonEmpty(subMember.uname) || "B站用户",
            avatarUrl: normalizeHttpsUrl(subMember.avatar),
            content: sm,
            createdAt: Number(sub.ctime || 0) || undefined,
            likes: Number(sub.like || 0) || 0,
          };
        })
        .filter(Boolean)
    : [];
  return {
    id: String(r.rpid_str || r.rpid || ""),
    author: nonEmpty(member.uname) || "B站用户",
    avatarUrl: normalizeHttpsUrl(member.avatar),
    content: msg,
    createdAt: Number(r.ctime || 0) || undefined,
    likes: Number(r.like || 0) || 0,
    replyCount: Number(r.rcount || subReplies.length || 0),
    location: loc ? loc.replace(/^IP属地[：:]s*/i, "") : undefined,
    replies: subReplies,
  };
}

export default definePlugin({
  id: "bilibili",
  name: "哔哩哔哩 (Bilibili)",
  version: "1.3.0",
  domain: "video",
  baseUrl: BASE_URL,
  group: "影视 · 官方平台",
  description:
    "哔哩哔哩官方 Web API，支持 WBI 签名、扫码/Cookie 登录、发现首页、全站/分区/番剧影视榜单、筛选搜索、多P与合集选集、链接直达及官方 CDN MP4 播放（未登录最高 720P，登录后最高 1080P）",
  checkKeyword: "黑神话",
  rateLimit: "2/1000",
  coverAspect: "16:9",
  weight: 95,
  headers: DEFAULT_HEADERS,
  mediaHeaders: MEDIA_HEADERS,
  exploreCategories: PUBLIC_CATEGORIES,
  settings: [
    {
      key: "preferredQuality",
      label: "首选画质（MP4）",
      type: "select",
      default: "auto",
      description:
        "单流 MP4 模式未登录最高 720P，登录账号后最高 1080P；4K/1080P60 等 DASH 音画分离流暂不支持",
      options: [
        { label: "自动（登录后 1080P / 未登录 720P）", value: "auto" },
        { label: "1080P 高清（需登录）", value: "80" },
        { label: "720P 高清", value: "64" },
        { label: "480P 清晰", value: "32" },
        { label: "360P 流畅", value: "16" },
      ],
    },
    {
      key: "avoidPcdn",
      label: "优先官方 CDN 节点",
      type: "switch",
      default: true,
      description: "自动过滤非常规端口与 PCDN 节点，优先选择 bilivideo.com 官方线路",
    },
    {
      key: "includeUgcSeason",
      label: "详情页展开 UP 主合集",
      type: "switch",
      default: true,
      description: "视频属于 UP 主合集时，额外生成合集选集分组方便连续播放",
    },
  ],
  filters: [
    {
      key: "searchType",
      label: "类型",
      type: "select",
      default: "video",
      options: [
        { label: "视频", value: "video" },
        { label: "番剧", value: "media_bangumi" },
        { label: "影视", value: "media_ft" },
      ],
    },
    {
      key: "order",
      label: "排序",
      type: "select",
      default: "totalrank",
      options: [
        { label: "综合排序", value: "totalrank" },
        { label: "最多播放", value: "click" },
        { label: "最新发布", value: "pubdate" },
        { label: "最多弹幕", value: "dm" },
        { label: "最多收藏", value: "stow" },
      ],
    },
    {
      key: "duration",
      label: "时长",
      type: "select",
      default: "0",
      options: [
        { label: "全部时长", value: "0" },
        { label: "10分钟以下", value: "1" },
        { label: "10-30分钟", value: "2" },
        { label: "30-60分钟", value: "3" },
        { label: "60分钟以上", value: "4" },
      ],
    },
    {
      key: "tids",
      label: "分区",
      type: "select",
      default: "0",
      options: SEARCH_TIDS_OPTIONS,
    },
  ],
  auth: {
    description:
      "支持哔哩哔哩 App 扫码登录或网页 Cookie 导入。登录后可解锁 1080P MP4 画质、个性化推荐、关注动态、稍后再看与观看历史。",
    cookieHint: "从浏览器开发者工具复制完整 Cookie（需包含 SESSDATA=...）",
    refreshes: ["home", "explore", "search", "detail", "stream"],
    qrCode: {
      create(ctx) {
        const resp = ctx.http.get(
          `${PASSPORT_BASE}/x/passport-login/web/qrcode/generate`,
          { headers: DEFAULT_HEADERS }
        );
        const json = resp.json();
        if (!json || Number(json.code) !== 0 || !json.data || !json.data.qrcode_key || !json.data.url) {
          throw new Error(
            `获取哔哩哔哩登录二维码失败：${(json && json.message) || `HTTP ${resp.status}`}`
          );
        }
        return {
          key: String(json.data.qrcode_key),
          qrUrl: String(json.data.url),
          message: "请使用哔哩哔哩 App 扫码确认登录（约 3 分钟有效）",
        };
      },
      poll(ctx, { key }) {
        const qrKey = String(key || "").trim();
        if (!qrKey) {
          return { status: "failed", message: "二维码凭证无效，请重新获取" };
        }
        const resp = ctx.http.get(
          `${PASSPORT_BASE}/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qrKey)}`,
          { headers: DEFAULT_HEADERS }
        );
        const json = resp.json();
        const d = (json && json.data) || {};
        const code = Number(d.code);
        if (code === 86101) {
          return { status: "waiting", message: "等待扫码" };
        }
        if (code === 86090) {
          return { status: "scanned", message: "已扫码，请在手机上点击确认登录" };
        }
        if (code === 86038) {
          return { status: "expired", message: "二维码已过期，请重新获取" };
        }
        if (code === 0) {
          // Extract auth cookies from cross-domain callback URL as fallback in addition to Set-Cookie
          if (d.url) {
            const qp = parseQueryParams(d.url);
            setBiliCookiePairs(ctx, {
              SESSDATA: qp.SESSDATA,
              bili_jct: qp.bili_jct,
              DedeUserID: qp.DedeUserID,
              DedeUserID__ckMd5: qp.DedeUserID__ckMd5,
              sid: qp.sid,
            });
          }
          ctx.storage.remove(STORAGE_WBI_KEY);
          ensureBuvid(ctx, false);
          const profile = fetchProfile(ctx);
          return {
            status: "confirmed",
            message: profile.nickname ? `登录成功：${profile.nickname}` : "登录成功",
            profile,
          };
        }
        return {
          status: "failed",
          message: String(d.message || json.message || "扫码状态异常，请重新获取二维码"),
        };
      },
    },
    cookie: {
      hint: "粘贴哔哩哔哩网页 Cookie（需包含 SESSDATA=...，也可直接粘贴 SESSDATA 值）",
      login(ctx, { cookie }) {
        const raw = String(cookie || "").trim();
        if (!raw) {
          return { ok: false, message: "请输入有效的 Cookie 内容" };
        }
        const normalized = raw.includes("=") ? raw : `SESSDATA=${raw}`;
        ctx.cookies.set(COOKIE_ORIGIN, normalized);
        ctx.storage.remove(STORAGE_WBI_KEY);
        ensureBuvid(ctx, false);
        const profile = fetchProfile(ctx);
        return {
          ok: profile.loggedIn,
          message: profile.loggedIn
            ? `已登录：${profile.nickname || profile.userId || ""}`
            : "Cookie 无效或已过期，请确认包含有效的 SESSDATA",
          profile,
        };
      },
    },
    getProfile(ctx) {
      return fetchProfile(ctx);
    },
    logout(ctx) {
      const jar = getAllBiliCookies(ctx);
      if (jar.bili_jct) {
        try {
          ctx.http.post(
            `${PASSPORT_BASE}/login/exit/v2`,
            { biliCSRF: jar.bili_jct },
            { headers: DEFAULT_HEADERS }
          );
        } catch {
          // Ignore upstream logout errors and clear local session anyway.
        }
      }
      ctx.cookies.clear();
      ctx.storage.remove(STORAGE_WBI_KEY);
      ctx.storage.remove(STORAGE_DYN_OFFSETS);
      return { ok: true };
    },
  },
  getCategories(ctx) {
    const list = hasSession(ctx)
      ? [...LOGIN_CATEGORIES, ...PUBLIC_CATEGORIES]
      : PUBLIC_CATEGORIES;
    return list.map((c) => ({ id: c.id, name: c.title }));
  },
  getHome(ctx) {
    ensureBuvid(ctx, false);
    /** @type {Array<import("../types/plugin-sdk.d.ts").PluginHomeSection<import("../types/plugin-sdk.d.ts").VideoSearchItem>>} */
    const sections = [];

    if (hasSession(ctx)) {
      try {
        const dyn = fetchDynamicVideos(ctx, 1);
        if (dyn.items.length > 0) {
          sections.push({
            id: "dynamic",
            title: "关注动态",
            subtitle: "已关注 UP 主最新投稿",
            style: "scroller",
            moreCategoryId: "dynamic",
            items: dyn.items.slice(0, 12),
          });
        }
      } catch {
        // Ignore personal feed failures on home.
      }
      try {
        const toview = fetchToviewVideos(ctx);
        if (toview.length > 0) {
          sections.push({
            id: "toview",
            title: "稍后再看",
            style: "scroller",
            moreCategoryId: "toview",
            items: toview.slice(0, 12),
          });
        }
      } catch {
        // Ignore toview failures on home.
      }
    }

    try {
      const rcmd = fetchRcmdVideos(ctx, 1, 12);
      if (rcmd.items.length > 0) {
        sections.push({
          id: "rcmd",
          title: hasSession(ctx) ? "为你推荐" : "首页推荐",
          style: "grid",
          moreCategoryId: "rcmd",
          items: rcmd.items.slice(0, 12),
        });
      }
    } catch {
      // Ignore recommendation failures.
    }

    try {
      const pop = fetchPopularVideos(ctx, 1, 12);
      if (pop.items.length > 0) {
        sections.push({
          id: "popular",
          title: "综合热门",
          style: "scroller",
          moreCategoryId: "popular",
          items: pop.items.slice(0, 12),
        });
      }
    } catch {
      // Ignore popular failures.
    }

    try {
      const rank = fetchRankingVideos(ctx, 0, 1);
      if (rank.items.length > 0) {
        sections.push({
          id: "rank_0",
          title: "全站排行榜",
          style: "scroller",
          moreCategoryId: "rank:0",
          items: rank.items.slice(0, 12),
        });
      }
    } catch {
      // Ignore ranking failures.
    }

    try {
      const bgm = fetchPgcRanking(ctx, 1);
      if (bgm.length > 0) {
        sections.push({
          id: "pgc_1",
          title: "番剧热播榜",
          style: "scroller",
          coverAspect: "3:4",
          moreCategoryId: "pgc:1",
          items: bgm.slice(0, 12),
        });
      }
    } catch {
      // Ignore bangumi ranking failures.
    }

    try {
      const precious = fetchPreciousVideos(ctx);
      if (precious.length > 0) {
        sections.push({
          id: "precious",
          title: "入站必刷",
          style: "scroller",
          moreCategoryId: "precious",
          items: precious.slice(0, 12),
        });
      }
    } catch {
      // Ignore precious list failures.
    }

    return sections;
  },
  browse(ctx, { categoryId, page }) {
    const cat = String(categoryId || "popular").trim() || "popular";
    const pg = Math.max(1, Number(page || 1));

    if (cat === "popular") {
      return fetchPopularVideos(ctx, pg, PAGE_SIZE);
    }
    if (cat === "rcmd") {
      return fetchRcmdVideos(ctx, pg, PAGE_SIZE);
    }
    if (cat === "precious") {
      return slicePage(fetchPreciousVideos(ctx), pg, PAGE_SIZE);
    }
    if (cat === "toview") {
      return slicePage(fetchToviewVideos(ctx), pg, PAGE_SIZE);
    }
    if (cat === "history") {
      return fetchHistoryVideos(ctx, pg);
    }
    if (cat === "dynamic") {
      return fetchDynamicVideos(ctx, pg);
    }
    if (cat.startsWith("rank:")) {
      const rid = Number(cat.slice(5)) || 0;
      return fetchRankingVideos(ctx, rid, pg);
    }
    if (cat.startsWith("pgc:")) {
      const st = Number(cat.slice(4)) || 1;
      return slicePage(fetchPgcRanking(ctx, st), pg, PAGE_SIZE);
    }
    return fetchPopularVideos(ctx, pg, PAGE_SIZE);
  },
  search(ctx, { keyword, page, filters }) {
    const kw = String(keyword == null ? "" : keyword).trim();
    if (!kw) return [];
    const pg = Math.max(1, Number(page || 1));

    if (pg === 1 && /^(?:BV[0-9A-Za-z]{10}|(?:av|ss|ep|md)\d+)$/i.test(kw)) {
      const direct = searchDirectTarget(ctx, kw);
      if (direct && direct.length > 0) return direct;
    }

    const f = filters || {};
    const searchType =
      f.searchType === "media_bangumi" || f.searchType === "media_ft"
        ? f.searchType
        : "video";

    const params = {
      search_type: searchType,
      keyword: kw,
      page: pg,
      page_size: PAGE_SIZE,
    };

    if (searchType === "video") {
      const order = nonEmpty(f.order);
      if (order && order !== "totalrank") params.order = order;
      const duration = Number(f.duration || 0);
      if (duration >= 1 && duration <= 4) params.duration = duration;
      const tids = Number(f.tids || 0);
      if (tids > 0) params.tids = tids;
    }

    const json = biliApiGet(ctx, "/x/web-interface/wbi/search/type", params, {
      wbi: true,
      needBuvid: true,
    });
    const list = (json.data && Array.isArray(json.data.result) && json.data.result) || [];
    if (searchType === "video") {
      return list.map(mapUgcVideoSummary).filter(Boolean);
    }
    return list.map(mapPgcSummary).filter(Boolean);
  },
  resolveUrl(ctx, { url }) {
    let raw = String(url || "").trim();
    if (!raw) return null;

    // Follow b23.tv / bili2233.cn short links
    if (/^https?:\/\/(?:b23\.tv|bili2233\.cn)\//i.test(raw)) {
      try {
        const resp = ctx.http.get(raw, { headers: DEFAULT_HEADERS });
        if (resp && resp.url) {
          raw = String(resp.url);
        }
      } catch {
        return null;
      }
    }

    if (!/(?:^|\/\/|\.)bilibili\.com(?:\/|$)/i.test(raw)) {
      return null;
    }

    const target = parseBiliTarget(raw);
    if (!target) return null;

    if (target.kind === "ugc") {
      try {
        const detail = fetchUgcDetail(ctx, target);
        return {
          kind: "item",
          vodId: detail.id,
          detailUrl: `${BASE_URL}/video/${encodeURIComponent(detail.id)}`,
          title: detail.title,
          subtitle: detail.director,
          coverUrl: detail.coverUrl,
        };
      } catch {
        const id = target.bvid || `av${target.aid}`;
        return {
          kind: "item",
          vodId: id,
          detailUrl: `${BASE_URL}/video/${encodeURIComponent(id)}`,
        };
      }
    }

    try {
      const detail = fetchPgcDetail(ctx, target);
      return {
        kind: "item",
        vodId: detail.id,
        detailUrl: `${BASE_URL}/bangumi/play/${encodeURIComponent(detail.id)}`,
        title: detail.title,
        subtitle: detail.remarks,
        coverUrl: detail.coverUrl,
      };
    } catch {
      const id = target.seasonId
        ? `ss${target.seasonId}`
        : target.epId
          ? `ep${target.epId}`
          : `md${target.mediaId}`;
      const detailUrl = target.mediaId
        ? `${BASE_URL}/bangumi/media/md${target.mediaId}`
        : `${BASE_URL}/bangumi/play/${encodeURIComponent(id)}`;
      return {
        kind: "item",
        vodId: id,
        detailUrl,
      };
    }
  },
  getDetail(ctx, { vodId, detailUrl }) {
    const target = parseBiliTarget(detailUrl) || parseBiliTarget(vodId);
    if (!target) {
      throw new Error(`无法识别的哔哩哔哩视频标识：${detailUrl || vodId || ""}`);
    }
    if (target.kind === "ugc") {
      return fetchUgcDetail(ctx, target);
    }
    return fetchPgcDetail(ctx, target);
  },
  getPlayInfo(ctx, { playUrl, quality }) {
    const target = parseBiliTarget(playUrl);
    if (!target) {
      throw new Error(`无法解析的哔哩哔哩播放地址：${playUrl || ""}`);
    }
    if (target.kind === "ugc") {
      return resolveUgcPlayInfo(ctx, target, quality);
    }
    return resolvePgcPlayInfo(ctx, target, quality);
  },
  getDanmaku(ctx, { playUrl, detailUrl, targetId }) {
    const { cid } = resolveBiliOidAndCid(ctx, [playUrl, detailUrl, targetId]);
    if (!cid) return { items: [], sourceLabel: "哔哩哔哩" };
    const resp = ctx.http.get(`https://api.bilibili.com/x/v1/dm/list.so?oid=${encodeURIComponent(cid)}`, {
      headers: {
        Referer: BASE_URL + "/",
        "User-Agent": DEFAULT_HEADERS["User-Agent"],
      },
    });
    if (!resp.ok) return { items: [], sourceLabel: "哔哩哔哩" };
    let xml = String(resp.text || "");
    if (!xml.includes("<d ") && resp.bodyBase64) {
      try {
        xml = ctx.crypto.inflateRaw(resp.bodyBase64, "base64", "utf8");
      } catch {
        // ignore inflate error
      }
    }
    return { xml, sourceLabel: "哔哩哔哩" };
  },
  getComments(ctx, { targetId, detailUrl, playUrl, page, sort }) {
    const { aid } = resolveBiliOidAndCid(ctx, [playUrl, detailUrl, targetId]);
    if (!aid) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    const sortCode = sort === "latest" ? 0 : 2;
    const json = biliApiGet(
      ctx,
      "/x/v2/reply",
      { type: 1, oid: aid, sort: sortCode, pn, ps: 20 },
      { wbi: false }
    );
    const d = (json && json.data) || {};
    const seen = new Set();
    const rawList = [];
    if (pn === 1 && sortCode === 2 && Array.isArray(d.hots)) {
      for (const h of d.hots) rawList.push(h);
    }
    if (Array.isArray(d.replies)) {
      for (const r of d.replies) rawList.push(r);
    }
    const items = [];
    for (const r of rawList) {
      const mapped = mapBiliReplyItem(r);
      if (!mapped || seen.has(mapped.id)) continue;
      seen.add(mapped.id);
      items.push(mapped);
    }
    const pageInfo = d.page || {};
    const total = Number(pageInfo.count || pageInfo.acount || items.length);
    const hasMore = pn * 20 < total && Array.isArray(d.replies) && d.replies.length > 0;
    return { items, total, hasMore };
  },
});
