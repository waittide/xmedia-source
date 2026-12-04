/// <reference path="../types/plugin-sdk.d.ts" />

const PICA_HOST = "https://picaapi.picacomic.com/";
const PICA_KEY = "C69BAF41DA5ABD1FFEDC6D2FEA56B";
const PICA_SECRET = "~d}$Q7$eIni=V)9\\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn";
const PICA_CATS = [
  "全彩",
  "長篇",
  "同人",
  "短篇",
  "單行本",
  "純愛",
  "百合花園",
  "耽美花園",
  "偽娘哲學",
  "後宮閃光",
  "扶他樂園",
  "姐姐系",
  "妹妹系",
  "性轉換",
  "人妻",
  "NTR",
  "強暴",
  "非人類",
  "足の恋",
  "SM",
  "重口地帶",
  "歐美",
  "Cosplay",
  "CG雜圖",
  "生肉",
  "英語 ENG",
  "WEBTOON",
  "艦隊收藏",
  "Love Live",
  "SAO 刀劍神域",
  "Fate",
  "東方",
  "禁書目錄",
  "圓神領域",
  "碧藍幻想",
];

function getChannel(ctx) {
  const ch = String((ctx.settings && ctx.settings.get("channel")) || "2").trim();
  return ch === "1" || ch === "2" || ch === "3" ? ch : "2";
}

function getImageQuality(ctx) {
  const q = String((ctx.settings && ctx.settings.get("imageQuality")) || "original").trim();
  return q === "low" || q === "medium" || q === "high" || q === "original" ? q : "original";
}

function buildHeaders(ctx, path, method, token) {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = ctx.crypto.randomBytes(16, "hex");
  const rawSig = `${path}${ts}${nonce}${method}${PICA_KEY}`.toLowerCase();
  const sig = ctx.crypto.hmacSha256(PICA_SECRET, rawSig, "hex");
  const headers = {
    "api-key": PICA_KEY,
    accept: "application/vnd.picacomic.com.v1+json",
    "app-channel": getChannel(ctx),
    time: ts,
    nonce,
    signature: sig,
    "app-version": "2.2.1.2.3.3",
    "app-uuid": "defaultUuid",
    "app-platform": "android",
    "app-build-version": "44",
    "Content-Type": "application/json; charset=UTF-8",
    "User-Agent": "okhttp/3.8.1",
    "image-quality": getImageQuality(ctx),
  };
  if (token) headers.authorization = token;
  return headers;
}

function picaRaw(ctx, path, method, body, token) {
  const opts = {
    url: PICA_HOST + path,
    method,
    headers: buildHeaders(ctx, path, method, token),
  };
  if (body != null) opts.json = body;
  const resp = ctx.http.request(opts);
  let json = null;
  try {
    json = resp.json();
  } catch {
    json = null;
  }
  return { status: resp.status, json, text: resp.text };
}

function picaErr(r) {
  return (r.json && (r.json.message || r.json.error)) || (r.status ? `HTTP ${r.status}` : "网络请求失败");
}

function picaSignIn(ctx, email, password) {
  if (!email || !password) {
    throw new Error("哔咔漫画需要登录：请在「设置 → 来源」中打开该源的登录面板，填写哔咔账号与密码");
  }
  const r = picaRaw(ctx, "auth/sign-in", "POST", { email, password }, null);
  const tk = r.json && r.json.data && r.json.data.token;
  if (!tk) {
    throw new Error(`哔咔登录失败：${picaErr(r)}`);
  }
  ctx.storage.set("pica_token", String(tk));
  ctx.storage.setJson("pica_creds", { email, password });
  return String(tk);
}

function picaToken(ctx) {
  const tk = ctx.storage.get("pica_token");
  if (tk) return String(tk);
  const creds = ctx.storage.getJson("pica_creds") || {};
  return picaSignIn(ctx, creds.email, creds.password);
}

function picaApi(ctx, path, method = "GET", body = null) {
  let tk = picaToken(ctx);
  let r = picaRaw(ctx, path, method, body, tk);
  if (r.status === 401) {
    ctx.storage.remove("pica_token");
    const creds = ctx.storage.getJson("pica_creds") || {};
    tk = picaSignIn(ctx, creds.email, creds.password);
    r = picaRaw(ctx, path, method, body, tk);
  }
  if (!r.json || r.status >= 400) {
    throw new Error(`哔咔接口错误（${String(path).split("?")[0]}）：${picaErr(r)}`);
  }
  return r.json.data || {};
}

function imgUrl(media) {
  if (!media || !media.path) return undefined;
  const p = String(media.path);
  if (p.startsWith("tobeimg/")) {
    return `https://img.picacomic.com/${p.slice(8)}`;
  }
  let fs = String(media.fileServer || "https://storage1.picacomic.com").replace(/\/+$/, "");
  if (!/\/static$/.test(fs)) fs += "/static";
  return `${fs}/${p.replace(/^\/+/, "")}`;
}

function extractDocs(data, key) {
  const v = data && data[key];
  if (!v) return [];
  if (Array.isArray(v)) return v;
  return Array.isArray(v.docs) ? v.docs : [];
}

function mapComicItem(c) {
  return {
    title: String(c.title || ""),
    comicUrl: `https://picaapi.picacomic.com/comics/${encodeURIComponent(String(c._id))}`,
    author: c.author ? String(c.author) : "",
    coverUrl: imgUrl(c.thumb),
    kind: Array.isArray(c.categories) ? c.categories.slice(0, 5).join(", ") : undefined,
    wordCount: `${c.pagesCount || 0}P / ${c.epsCount || 0}话`,
    lastChapter: c.finished ? "已完结" : "连载中",
  };
}

function comicIdFromUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  const m = /\/comics\/([^/?#]+)/.exec(s);
  return m ? decodeURIComponent(m[1]) : s;
}

function buildExploreCategories() {
  const base = [
    { title: "最近更新", id: "latest" },
    { title: "24 小时排行", id: "rank:H24" },
    { title: "7 日排行", id: "rank:D7" },
    { title: "30 日排行", id: "rank:D30" },
    { title: "随机本子", id: "random" },
  ];
  for (let i = 0; i < PICA_CATS.length; i++) {
    base.push({ title: PICA_CATS[i], id: `cat:${i}` });
  }
  return base;
}

export default definePlugin({
  id: "picacomic",
  name: "哔咔漫画",
  version: "2.1.0",
  domain: "comic",
  baseUrl: "https://picaapi.picacomic.com",
  group: "R18,中文",
  description:
    "哔咔漫画官方 App API（HMAC-SHA256 签名）。需在「设置 → 来源」中通过账号密码登录，支持在插件设置中切换分流通道与画质。",
  checkKeyword: "全彩",
  rateLimit: "2/1000",
  weight: 50,
  headers: {
    "User-Agent": "okhttp/3.8.1",
  },
  mediaHeaders: {
    "User-Agent": "okhttp/3.8.1",
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  },
  settings: [
    {
      key: "channel",
      label: "分流通道",
      type: "select",
      default: "2",
      options: [
        { value: "1", label: "分流 1" },
        { value: "2", label: "分流 2（推荐）" },
        { value: "3", label: "分流 3" },
      ],
    },
    {
      key: "imageQuality",
      label: "图片画质",
      type: "select",
      default: "original",
      options: [
        { value: "original", label: "原图" },
        { value: "high", label: "高清" },
        { value: "medium", label: "中等" },
        { value: "low", label: "低清" },
      ],
    },
  ],
  exploreCategories: buildExploreCategories(),
  auth: {
    description: "使用哔咔漫画账号（邮箱/用户名）与密码登录",
    refreshes: ["explore", "search"],
    password: {
      login(ctx, { username, password }) {
        const email = String(username || "").trim();
        ctx.storage.remove("pica_token");
        picaSignIn(ctx, email, String(password || ""));
        const data = picaApi(ctx, "users/profile");
        const u = data.user || {};
        return {
          ok: true,
          message: u.name ? `登录成功：${u.name}` : "哔咔登录成功",
          profile: {
            loggedIn: true,
            userId: u._id ? String(u._id) : undefined,
            nickname: u.name ? String(u.name) : email,
            avatarUrl: imgUrl(u.avatar),
            vipLabel: u.level != null ? `Lv.${u.level}` : undefined,
          },
        };
      },
    },
    getProfile(ctx) {
      const tk = ctx.storage.get("pica_token");
      const creds = ctx.storage.getJson("pica_creds");
      if (!tk && (!creds || !creds.email)) {
        return { loggedIn: false, message: "未登录" };
      }
      try {
        const data = picaApi(ctx, "users/profile");
        const u = data.user || {};
        return {
          loggedIn: true,
          userId: u._id ? String(u._id) : undefined,
          nickname: u.name ? String(u.name) : (creds && creds.email) || undefined,
          avatarUrl: imgUrl(u.avatar),
          vipLabel: u.level != null ? `Lv.${u.level}` : undefined,
        };
      } catch (e) {
        return { loggedIn: false, message: e instanceof Error ? e.message : String(e) };
      }
    },
    logout(ctx) {
      ctx.storage.remove("pica_token");
      ctx.storage.remove("pica_creds");
      return { ok: true };
    },
  },
  search(ctx, { keyword, page }) {
    const pg = Number(page) || 1;
    const d = picaApi(ctx, `comics/advanced-search?page=${pg}`, "POST", {
      keyword: String(keyword || ""),
      sort: "dd",
    });
    return extractDocs(d, "comics").map(mapComicItem);
  },
  explore(ctx, { categoryId, page }) {
    const token = String(categoryId || "latest").trim();
    const pg = Number(page) || 1;
    let docs = [];
    if (token === "latest") {
      docs = extractDocs(picaApi(ctx, `comics?page=${pg}&s=dd`), "comics");
    } else if (token === "random") {
      docs = pg > 1 ? [] : extractDocs(picaApi(ctx, "comics/random"), "comics");
    } else {
      const rankMatch = /^rank:(H24|D7|D30)$/.exec(token);
      if (rankMatch) {
        docs =
          pg > 1
            ? []
            : extractDocs(picaApi(ctx, `comics/leaderboard?tt=${rankMatch[1]}&ct=VC`), "comics");
      } else {
        const catMatch = /^cat:(\d+)$/.exec(token);
        if (catMatch) {
          const cat = PICA_CATS[Number(catMatch[1])];
          if (cat) {
            docs = extractDocs(
              picaApi(ctx, `comics?page=${pg}&c=${encodeURIComponent(cat)}&s=dd`),
              "comics"
            );
          }
        }
      }
    }
    return docs.map(mapComicItem);
  },
  getDetail(ctx, { comicUrl }) {
    const id = comicIdFromUrl(comicUrl);
    const d = picaApi(ctx, `comics/${encodeURIComponent(id)}`);
    const c = d.comic || {};
    const introParts = [];
    if (c.description) introParts.push(String(c.description));
    if (Array.isArray(c.tags) && c.tags.length) introParts.push(`标签: ${c.tags.join(", ")}`);
    introParts.push(`观看: ${c.totalViews || 0} · 喜欢: ${c.totalLikes || 0}`);
    if (c.updated_at) introParts.push(`更新: ${String(c.updated_at).slice(0, 10)}`);

    const author = [c.author, c.chineseTeam]
      .filter((x) => x && String(x).trim())
      .join(" / ");
    const kinds = [].concat(c.categories || [], c.tags || []).slice(0, 12).join(", ");

    return {
      title: String(c.title || ""),
      comicUrl: `https://picaapi.picacomic.com/comics/${encodeURIComponent(String(c._id || id))}`,
      tocUrl: `https://picaapi.picacomic.com/comics/${encodeURIComponent(String(c._id || id))}`,
      author,
      coverUrl: imgUrl(c.thumb),
      intro: introParts.join("\n"),
      kind: kinds,
      status: c.finished ? "已完结" : "连载中",
      lastChapter: `${c.epsCount || 0}话`,
      wordCount: `${c.pagesCount || 0}P`,
      readingDirection: "rtl",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const id = comicIdFromUrl(tocUrl);
    const all = [];
    let totalPages = 1;
    for (let p = 1; p <= totalPages && p <= 25; p++) {
      const d = picaApi(ctx, `comics/${encodeURIComponent(id)}/eps?page=${p}`);
      const e = d.eps || {};
      totalPages = Number(e.pages || 1);
      const docs = e.docs || [];
      for (const ep of docs) {
        all.push({
          order: Number(ep.order || 0),
          title: ep.title || `第${ep.order}话`,
          url: `https://picaapi.picacomic.com/comics/${encodeURIComponent(id)}/order/${encodeURIComponent(
            String(ep.order)
          )}/pages`,
          updateTime: String(ep.updated_at || "").slice(0, 10),
        });
      }
    }
    all.sort((a, b) => a.order - b.order);
    return all.map(({ title, url, updateTime }) => ({ title, url, updateTime }));
  },
  getPages(ctx, { chapterUrl }) {
    const m = /\/comics\/([^/]+)\/order\/([^/]+)\/pages/.exec(String(chapterUrl || ""));
    if (!m) return [];
    const id = decodeURIComponent(m[1]);
    const order = decodeURIComponent(m[2]);
    const urls = [];
    let totalPages = 1;
    for (let p = 1; p <= totalPages && p <= 30; p++) {
      const d = picaApi(
        ctx,
        `comics/${encodeURIComponent(id)}/order/${encodeURIComponent(order)}/pages?page=${p}`
      );
      const pg = d.pages || {};
      totalPages = Number(pg.pages || 1);
      const docs = pg.docs || [];
      for (const doc of docs) {
        const u = imgUrl(doc.media);
        if (u) urls.push(u);
      }
    }
    return urls;
  },
  getComments(ctx, { targetId, detailUrl, comicUrl, chapterUrl, page }) {
    const id = comicIdFromUrl(detailUrl || comicUrl || chapterUrl || targetId || "");
    if (!id) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    const d = picaApi(ctx, `comics/${encodeURIComponent(id)}/comments?page=${pn}`);
    const commentsObj = (d && d.comments) || {};
    const docs = Array.isArray(commentsObj.docs) ? commentsObj.docs : [];
    const tops = pn === 1 && Array.isArray(d && d.topComments) ? d.topComments : [];
    const seen = new Set();
    const items = [];
    for (const c of [...tops, ...docs]) {
      if (!c || c.hide) continue;
      const cid = String(c._id || c.id || "");
      if (cid && seen.has(cid)) continue;
      if (cid) seen.add(cid);
      const content = String(c.content || "").trim();
      if (!content) continue;
      const user = c._user || {};
      items.push({
        id: cid || `pica-${pn}-${items.length}`,
        author: String(user.name || "哔咔用户").trim(),
        avatarUrl: imgUrl(user.avatar) || undefined,
        content,
        createdAt: c.created_at ? String(c.created_at) : undefined,
        likes: Number(c.likesCount || 0) || 0,
        replyCount: Number(c.commentsCount || 0) || 0,
      });
    }
    const total = Number(commentsObj.total || items.length);
    const totalPages = Number(commentsObj.pages || 1);
    return {
      items,
      total,
      hasMore: pn < totalPages && docs.length > 0,
    };
  },
});
