/// <reference path="../types/plugin-sdk.d.ts" />

const LOCAL_VERSION = "26.10.10";
const HOSTS = [
  "https://v1.qingtian618.com",
  "https://cdn.qingtian618.com",
  "https://v2.qingtian618.com",
  "https://v3.qingtian618.com",
  "https://v4.qingtian618.com",
  "https://v5.qingtian618.com",
  "https://v6.qingtian618.com",
  "https://v7.qingtian618.com",
];

function ensureDeviceId(ctx) {
  let dev = ctx.storage.get("qt_device_id");
  if (!dev) {
    dev = ctx.crypto.md5(`guangyu:${Date.now()}:${ctx.crypto.randomBytes(8, "hex")}`);
    ctx.storage.set("qt_device_id", dev);
  }
  return dev;
}

function getToken(ctx) {
  const stored = ctx.storage.get("qt_token");
  if (stored) return stored.trim();
  for (const h of HOSTS) {
    const val = ctx.cookies.get(h, "qttoken");
    if (val) return val.trim();
  }
  return "";
}

function saveToken(ctx, token) {
  const clean = String(token || "").trim();
  if (!clean) return;
  ctx.storage.set("qt_token", clean);
  for (const h of HOSTS) {
    ctx.cookies.set(h, `qttoken=${clean}`);
  }
}

function clearToken(ctx) {
  ctx.storage.remove("qt_token");
  ctx.cookies.clear();
}

function candidateHosts(ctx) {
  const preferred = String(ctx.settings.host || HOSTS[0]).trim();
  const list = [preferred, ...HOSTS.filter((h) => h !== preferred)];
  return ctx.settings.autoSwitch === false ? [preferred] : list;
}

function qtRequest(ctx, path, method = "GET", body = null) {
  const token = getToken(ctx);
  const deviceId = ensureDeviceId(ctx);
  const headers = {
    Cookie: `qttoken=${token}; deviceId=${deviceId}`,
    "Content-Type": "application/json",
  };
  const hosts = candidateHosts(ctx);
  let lastError = null;

  for (const host of hosts) {
    const url = path.startsWith("http") ? path : `${host}${path}`;
    try {
      const opts = { url, method, headers };
      if (method !== "GET" && body != null) {
        opts.json = body;
      }
      const resp = ctx.http.request(opts);
      if (resp.status >= 500) {
        lastError = new Error(`HTTP ${resp.status}`);
        continue;
      }
      return resp.json();
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(
    `光遇聚合请求失败，请检查网络或切换线路：${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

function encodePayload(obj) {
  return `data:application/json,${encodeURIComponent(JSON.stringify(obj))}`;
}

function decodePayload(rawUrl) {
  const s = String(rawUrl || "").trim();
  const prefix = "data:application/json,";
  if (s.startsWith(prefix)) {
    return JSON.parse(decodeURIComponent(s.slice(prefix.length)));
  }
  return JSON.parse(s);
}

function parseSearchShortcut(rawKeyword, defaultTab, defaultSource) {
  let kw = String(rawKeyword || "").trim();
  let tab = defaultTab || "小说";
  let source = defaultSource || "全部";

  const tabMatch = /^([xtmdXTMD])[:：](.+)$/.exec(kw);
  if (tabMatch) {
    const code = tabMatch[1].toLowerCase();
    kw = tabMatch[2].trim();
    if (code === "x") tab = "小说";
    else if (code === "t") tab = "听书";
    else if (code === "m") tab = "漫画";
    else if (code === "d") tab = "短剧";
  }

  const atIdx = kw.lastIndexOf("@");
  if (atIdx > 0 && atIdx < kw.length - 1) {
    source = kw.slice(atIdx + 1).trim();
    kw = kw.slice(0, atIdx).trim();
  }
  return { kw, tab, source };
}

function fetchLocalHtml(ctx, url) {
  if (!url || ctx.settings.networkMode !== "本地") return "";
  try {
    return ctx.http.get(url, { headers: { Referer: url } }).text || "";
  } catch {
    return "";
  }
}

function formatVipLabel(res) {
  const isVip = Number(res.is_vip || 0);
  if (isVip === 0) return "普通用户";
  const label = isVip === 1 ? "VIP" : "SVIP";
  const end = Number(res.vip_end_time || 0);
  if (!end || Math.floor(Date.now() / 1000) > end) return `${label} (已过期)`;
  if (end >= 1912946812) return `${label} (永久)`;
  const d = new Date(end * 1000);
  const pad = (n) => (n < 10 ? "0" : "") + n;
  return `${label} (${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())})`;
}

function fetchUserProfile(ctx) {
  const token = getToken(ctx);
  if (token.length <= 10) {
    return { loggedIn: false, message: "未登录" };
  }
  try {
    const res = qtRequest(ctx, "/user_api", "POST", {});
    if (res.id == null) {
      return { loggedIn: false, message: res.msg || "获取用户信息失败" };
    }
    return {
      loggedIn: true,
      userId: String(res.id),
      nickname: String(res.nickname || res.email || ""),
      vipLabel: formatVipLabel(res),
    };
  } catch (e) {
    return { loggedIn: false, message: e instanceof Error ? e.message : String(e) };
  }
}

function mapBookItem(item, fallbackTab) {
  const itemTab = item.tab || fallbackTab || "小说";
  const cleanName = String(item.book_name || "").replace(/（别名：.*?）/g, "").trim();
  const kind = [item.status, item.score, item.tags || item.category, item.last_chapter_update_time]
    .filter((x) => x != null && String(x).trim() !== "" && String(x).trim() !== "0")
    .join(", ");
  const lastChapter = [item.source, item.last_chapter_title].filter(Boolean).join(" ");
  return {
    name: cleanName,
    author: item.author ? String(item.author) : "",
    bookUrl: encodePayload({
      book_id: item.book_id,
      sources: item.source,
      tab: itemTab,
      url: item.toc_url || "",
    }),
    coverUrl: item.thumb_url ? String(item.thumb_url) : undefined,
    intro: item.abstract ? String(item.abstract) : undefined,
    kind: kind || undefined,
    lastChapter: lastChapter || undefined,
    wordCount: item.word_number ? String(item.word_number) : undefined,
  };
}

function toRelativeDiscoverPath(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s || s.startsWith("{{")) return "";
  const rel = /^https?:\/\//i.test(s)
    ? s.replace(/^https?:\/\/[^/]+/i, "")
    : s.startsWith("/")
      ? s
      : `/${s}`;
  return encodeURI(rel).replace(/%7B%7Bpage%7D%7D/gi, "{{page}}");
}

function fetchDiscoverStyle(ctx) {
  const source = String(ctx.settings.discoverSource || "番茄").trim() || "番茄";
  const channel = String(ctx.settings.discoverChannel || "男频").trim() || "男频";
  const tab = String(ctx.settings.tab || "小说").trim() || "小说";
  const path =
    `/discovestyle?source=${encodeURIComponent(source)}` +
    `&source_type=${encodeURIComponent(channel)}` +
    `&tab=${encodeURIComponent(tab)}`;
  const res = qtRequest(ctx, path, "GET");
  const list = Array.isArray(res && res.data) ? res.data : [];
  const seen = new Set();
  const entries = [];
  for (const entry of list) {
    const title = String((entry && entry.title) || "").trim();
    const rel = toRelativeDiscoverPath(entry && entry.url);
    if (!title || !rel || seen.has(title)) continue;
    seen.add(title);
    entries.push({ title, path: rel });
  }
  return { source, channel, tab, entries };
}

function fetchDiscoverBooks(ctx, pathTemplate, page, fallbackTab) {
  const pg = Math.max(1, Number(page || 1));
  const resolvedPath = String(pathTemplate || "").replace(/\{\{page\}\}/g, String(pg));
  if (!resolvedPath) return [];
  const res = qtRequest(ctx, resolvedPath, "GET");
  const list = Array.isArray(res && res.data) ? res.data : [];
  return list.filter((x) => x && x.book_name).map((item) => mapBookItem(item, fallbackTab));
}

function resolveBuiltinDiscoverPath(ctx, categoryId) {
  const channel = String(ctx.settings.discoverChannel || "男频").trim();
  const isFemale = channel === "女频";
  const gender = isFemale ? "0" : "1";
  const subTab = isFemale ? "4" : "5";

  if (categoryId === "rank:200") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=200&gender=${gender}&is_ranking=1&new=1&specific_sub_tab_type=${subTab}&page={{page}}`;
  }
  if (categoryId === "rank:102") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=102&gender=${gender}&is_ranking=1&new=1&specific_sub_tab_type=${subTab}&page={{page}}`;
  }
  if (categoryId === "rank:109") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=109&gender=${gender}&is_ranking=1&new=1&specific_sub_tab_type=${subTab}&page={{page}}`;
  }
  if (categoryId === "rank:111") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=111&gender=${gender}&is_ranking=1&new=1&specific_sub_tab_type=${subTab}&page={{page}}`;
  }
  if (categoryId === "rank:101") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=101&gender=${gender}&is_ranking=1&new=1&page={{page}}`;
  }
  if (categoryId === "female:200") {
    return `/get_discover?source=${encodeURIComponent("番茄")}&tab=${encodeURIComponent("小说")}&bdtype=200&gender=0&is_ranking=1&new=1&specific_sub_tab_type=4&page={{page}}`;
  }
  if (categoryId === "qimao:203") {
    return `/discovedata?category=category&gender=2&category_id=203&need_filters=1&need_category=1&page={{page}}&source=${encodeURIComponent("七猫")}&tab=${encodeURIComponent("小说")}`;
  }
  return "";
}

function matchMoreCategoryId(title, path) {
  if (title === "巅峰榜") return "rank:200";
  if (title === "黑马榜") return "rank:102";
  if (title === "追更榜") return "rank:109";
  if (title === "阅读榜") return "rank:111";
  if (title === "推荐榜") return "rank:101";
  return path;
}

export default definePlugin({
  id: "guangyu-aggregator",
  name: "光遇聚合",
  version: "26.10.12",
  domain: "book",
  baseUrl: HOSTS[0],
  group: "聚合书源",
  description:
    "晴天光遇聚合书源（支持发现首页榜单/分类浏览、小说/听书/漫画/短剧聚合搜索、x:/t:/m:/d:书名@来源 快捷搜索、线路自动切换与账号登录）",
  checkKeyword: "我的@番茄",
  weight: 1,
  exploreCategories: [
    { title: "巅峰榜", id: "rank:200" },
    { title: "黑马榜", id: "rank:102" },
    { title: "追更榜", id: "rank:109" },
    { title: "阅读榜", id: "rank:111" },
    { title: "推荐榜", id: "rank:101" },
    { title: "女频巅峰", id: "female:200" },
    { title: "七猫热门", id: "qimao:203" },
  ],
  settings: [
    {
      key: "networkGroup",
      label: "线路与网络设置",
      type: "group",
      footer: "默认开启失败自动切换，在主节点波动时自动轮询备用 CDN 节点。",
      items: [
        {
          key: "host",
          label: "首选服务线路",
          type: "select",
          default: HOSTS[0],
          options: HOSTS.map((h) => ({ label: h.replace("https://", ""), value: h })),
        },
        {
          key: "autoSwitch",
          label: "失败自动切换线路",
          type: "switch",
          default: true,
        },
        {
          key: "networkMode",
          label: "网络访问模式",
          type: "select",
          default: "服务器",
          options: [
            { label: "服务器", value: "服务器" },
            { label: "本地", value: "本地" },
          ],
        },
      ],
    },
    {
      key: "searchGroup",
      label: "聚合检索偏好",
      type: "group",
      footer: "亦可在搜索框中使用 x:/t:/m:/d:书名@来源 临时覆盖默认模式与平台。",
      items: [
        {
          key: "tab",
          label: "默认搜索模式",
          type: "select",
          default: "小说",
          options: [
            { label: "小说", value: "小说" },
            { label: "听书", value: "听书" },
            { label: "漫画", value: "漫画" },
            { label: "短剧", value: "短剧" },
          ],
        },
        {
          key: "sourceFilter",
          label: "默认搜索来源",
          type: "text",
          default: "全部",
          description: "支持填写具体平台名（如 番茄、七猫）或 全部",
        },
        {
          key: "forceSearch",
          label: "强制搜索已禁用来源",
          type: "switch",
          default: false,
        },
        {
          key: "discoverSource",
          label: "发现首页平台",
          type: "select",
          default: "番茄",
          options: [
            { label: "番茄", value: "番茄" },
            { label: "七猫", value: "七猫" },
            { label: "QQ阅读", value: "QQ阅读" },
            { label: "书旗", value: "书旗" },
            { label: "塔读", value: "塔读" },
            { label: "豆瓣阅读", value: "豆瓣阅读" },
          ],
        },
        {
          key: "discoverChannel",
          label: "发现首页频道",
          type: "select",
          default: "男频",
          options: [
            { label: "男频", value: "男频" },
            { label: "女频", value: "女频" },
          ],
        },
      ],
    },
    {
      key: "readerGroup",
      label: "阅读与听书展示",
      type: "group",
      items: [
        {
          key: "showSourceInToc",
          label: "目录末章显示来源",
          type: "switch",
          default: true,
        },
        {
          key: "showImages",
          label: "正文显示图片",
          type: "switch",
          default: true,
        },
        {
          key: "customTone",
          label: "自定义参数 / 听书音色 ID",
          type: "text",
          default: "",
          placeholder: "默认 4",
        },
      ],
    },
  ],
  auth: {
    description: "使用光遇聚合邮箱账号与密码登录，或导入 qttoken Cookie",
    cookieHint: "qttoken=...",
    refreshes: ["home", "explore", "content", "search"],
    password: {
      login(ctx, { username, password }) {
        const email = String(username || "").trim();
        const pwd = String(password || "");
        if (!email || !pwd) {
          throw new Error("请输入账号邮箱与密码");
        }
        if (!email.includes("@")) {
          throw new Error("请输入正确的邮箱格式");
        }
        const res = qtRequest(ctx, "/login_api", "POST", {
          register_email: email,
          password: pwd,
        });
        if (Number(res.code) !== 0 || !res.key) {
          throw new Error(res.msg || "登录失败，请检查账号密码或更换线路重试");
        }
        saveToken(ctx, res.key);
        const profile = fetchUserProfile(ctx);
        return { ok: true, message: "登录成功", profile };
      },
    },
    cookie: {
      hint: "粘贴包含 qttoken=... 的 Cookie（或直接粘贴 qttoken 值）",
      login(ctx, { cookie }) {
        const m = /qttoken=([^;\s]+)/.exec(String(cookie || ""));
        const token = m ? m[1] : String(cookie || "").trim();
        if (!token) throw new Error("未识别到有效的 qttoken");
        saveToken(ctx, token);
        const profile = fetchUserProfile(ctx);
        return {
          ok: profile.loggedIn,
          message: profile.loggedIn ? "登录成功" : profile.message || "已保存凭证",
          profile,
        };
      },
    },
    getProfile(ctx) {
      return fetchUserProfile(ctx);
    },
    logout(ctx) {
      clearToken(ctx);
      return { ok: true };
    },
  },
  getHome(ctx) {
    const source = String(ctx.settings.discoverSource || "番茄").trim() || "番茄";
    const tab = String(ctx.settings.tab || "小说").trim() || "小说";
    const targets =
      source === "番茄" && tab === "小说"
        ? [
            { title: "巅峰榜", moreCategoryId: "rank:200", path: resolveBuiltinDiscoverPath(ctx, "rank:200") },
            { title: "黑马榜", moreCategoryId: "rank:102", path: resolveBuiltinDiscoverPath(ctx, "rank:102") },
            { title: "追更榜", moreCategoryId: "rank:109", path: resolveBuiltinDiscoverPath(ctx, "rank:109") },
          ]
        : fetchDiscoverStyle(ctx)
            .entries.slice(0, 3)
            .map((e) => ({
              title: e.title,
              moreCategoryId: matchMoreCategoryId(e.title, e.path),
              path: e.path,
            }));

    const sections = [];
    for (let i = 0; i < targets.length; i += 1) {
      const entry = targets[i];
      try {
        const items = fetchDiscoverBooks(ctx, entry.path, 1, tab);
        if (items.length > 0) {
          sections.push({
            id: `gy_${i}`,
            title: entry.title,
            style: "scroller",
            moreCategoryId: entry.moreCategoryId,
            items: items.slice(0, 15),
          });
        }
      } catch {
        // Ignore single-section failure so remaining home sections still render.
      }
    }
    return sections;
  },
  explore(ctx, { categoryId, page }) {
    const rawId = String(categoryId || "rank:200").trim() || "rank:200";
    const tab = String(ctx.settings.tab || "小说").trim() || "小说";
    const builtinPath = resolveBuiltinDiscoverPath(ctx, rawId);
    if (builtinPath) {
      return fetchDiscoverBooks(ctx, builtinPath, page, tab);
    }
    if (rawId.startsWith("/get_discover") || rawId.startsWith("/discovedata")) {
      return fetchDiscoverBooks(ctx, rawId, page, tab);
    }
    const { entries } = fetchDiscoverStyle(ctx);
    const matched = entries.find((e) => e.title === rawId || e.path === rawId) || entries[0];
    if (!matched) return [];
    return fetchDiscoverBooks(ctx, matched.path, page, tab);
  },
  search(ctx, { keyword, page }) {
    const { kw, tab, source } = parseSearchShortcut(
      keyword,
      ctx.settings.tab,
      ctx.settings.sourceFilter
    );
    if (!kw) return [];
    const disabledSources = ctx.settings.forceSearch ? "1" : "0";
    const path =
      `/search?title=${encodeURIComponent(kw)}` +
      `&tab=${encodeURIComponent(tab)}` +
      `&source=${encodeURIComponent(source)}` +
      `&page=${Math.max(1, Number(page || 1))}` +
      `&disabled_sources=${disabledSources}`;
    const res = qtRequest(ctx, path, "GET");
    const list = (res && res.data) || [];
    return list.map((item) => mapBookItem(item, tab));
  },
  getBookInfo(ctx, { bookUrl }) {
    const p = decodePayload(bookUrl);
    const html = fetchLocalHtml(ctx, p.url);
    const varia = JSON.stringify({ custom: String(ctx.settings.customTone || "") });
    const reqPath =
      `/detail?book_id=${encodeURIComponent(p.book_id)}` +
      `&source=${encodeURIComponent(p.sources)}` +
      `&tab=${encodeURIComponent(p.tab)}` +
      `&variable=${encodeURIComponent(varia)}`;
    const resp = qtRequest(ctx, reqPath, "POST", { html });
    const d = (resp && resp.data) || {};
    const bookName = String(d.book_name || "").replace(/（别名：.*?）/g, "").trim();
    const introParts = [];
    if (d.source) introParts.push(`数据来源：${d.source}`);
    if (d.tags) introParts.push(`分类：${d.tags}`);
    if (d.role) introParts.push(`主角：${d.role}`);
    if (d.score) introParts.push(`评分：${d.score}`);
    if (d.abstract) introParts.push(`\n${d.abstract}`);
    if (d.copyright_info) introParts.push(`\n${d.copyright_info}`);

    return {
      name: bookName,
      author: d.author ? String(d.author) : "",
      bookUrl,
      tocUrl: encodePayload({
        book_name: bookName,
        author: d.author || "",
        abstract: d.abstract || "",
        thumb_url: d.thumb_url || "",
        book_id: d.book_id || p.book_id,
        sources: d.source || p.sources,
        tab: d.tab || p.tab,
        url: d.toc_url || p.url || "",
      }),
      coverUrl: d.thumb_url ? String(d.thumb_url) : undefined,
      intro: introParts.join("\n"),
      kind: [d.status, d.score, d.tags].filter(Boolean).join(", ") || undefined,
      lastChapter: d.last_chapter_title ? String(d.last_chapter_title) : undefined,
      wordCount: d.word_number ? String(d.word_number) : undefined,
    };
  },
  getToc(ctx, { tocUrl }) {
    const p = decodePayload(tocUrl);
    const html = fetchLocalHtml(ctx, p.url);
    const varia = JSON.stringify({ custom: String(ctx.settings.customTone || "") });
    const reqPath =
      `/catalog?book_id=${encodeURIComponent(p.book_id)}` +
      `&source=${encodeURIComponent(p.sources)}` +
      `&tab=${encodeURIComponent(p.tab)}` +
      `&variable=${encodeURIComponent(varia)}`;
    const resp = qtRequest(ctx, reqPath, "POST", { html });
    const list = (resp && resp.data) || [];
    const showSource = ctx.settings.showSourceInToc !== false;

    return list.map((item, idx) => {
      const isLast = idx === list.length - 1;
      let title = String(item.title || "");
      if (showSource && isLast && item.source && title) {
        title = `${item.source}:${title}`;
      }
      const itemSource = item.source || p.sources;
      const isVolume = itemSource === "卷";
      return {
        title,
        url: isVolume
          ? ""
          : encodePayload({
              book_id: p.book_id,
              item_id: item.item_id,
              title,
              sources: itemSource,
              tab: item.tab || p.tab,
              url: item.toc_url || "",
            }),
        updateTime: item.first_pass_time ? String(item.first_pass_time) : undefined,
        isVolume,
      };
    });
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const p = decodePayload(chapterUrl);
    const html = fetchLocalHtml(ctx, p.url);
    const toneId = String(ctx.settings.customTone || "").trim() || "4";
    const varia = JSON.stringify({ custom: String(ctx.settings.customTone || "") });
    const resp = qtRequest(ctx, "/content", "POST", {
      html,
      item_id: p.item_id,
      source: p.sources,
      tab: p.tab,
      tone_id: toneId,
      variable: varia,
      version: LOCAL_VERSION,
      god: false,
    });
    let rawHtml = String((resp && (resp.content || (resp.data && resp.data.content))) || "");
    if (!rawHtml.trim()) {
      const errMsg =
        (resp && (resp.msg || resp.message || resp.error)) ||
        "未获取到章节正文，请检查书源登录状态或切换线路后重试";
      throw new Error(String(errMsg));
    }
    if (ctx.settings.showImages === false) {
      rawHtml = rawHtml.replace(/<img\b[^>]*>/gi, "");
    }
    const rawTitle = (chapter && chapter.title) || p.title || "";
    const cleanTitle = p.sources ? rawTitle.replace(`${p.sources}:`, "") : rawTitle;
    return {
      title: cleanTitle,
      rawHtml,
    };
  },
});
