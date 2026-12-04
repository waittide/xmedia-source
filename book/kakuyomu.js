/// <reference path="../types/plugin-sdk.d.ts" />

const BASE_URL = "https://kakuyomu.jp";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "ja,zh-CN;q=0.9,en;q=0.7",
  Referer: `${BASE_URL}/`,
};

const GENRE_LABELS = {
  FANTASY: "异世界奇幻",
  ACTION: "现代奇幻",
  SF: "科幻",
  LOVE_STORY: "恋爱",
  ROMANCE: "浪漫喜剧",
  DRAMA: "现代戏剧",
  HORROR: "恐怖",
  MYSTERY: "推理",
  NONFICTION: "散文·纪实",
  HISTORY: "历史·时代·传奇",
  CRITICISM: "创作论·评论",
  OTHERS: "诗·童话·其他",
};

const GENRE_SLUGS = {
  FANTASY: "fantasy",
  ACTION: "action",
  SF: "sf",
  LOVE_STORY: "love_story",
  ROMANCE: "romance",
  DRAMA: "drama",
  HORROR: "horror",
  MYSTERY: "mystery",
  NONFICTION: "nonfiction",
  HISTORY: "history",
  CRITICISM: "criticism",
  OTHERS: "others",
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

function formatDate(iso) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(iso || "").trim());
  return m ? m[1] : undefined;
}

function fetchApolloState(ctx, pathOrUrl, query) {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${BASE_URL}${pathOrUrl}`;
  const resp = ctx.http.get(url, { query, headers: DEFAULT_HEADERS });
  if (!resp.ok) {
    throw new Error(`Kakuyomu 请求失败 (HTTP ${resp.status})`);
  }
  const html = String(resp.text || "");
  const m = /<script\b[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!m) {
    throw new Error("未能从 Kakuyomu 页面提取结构化数据");
  }
  const parsed = JSON.parse(m[1]);
  const apollo =
    (parsed &&
      parsed.props &&
      parsed.props.pageProps &&
      parsed.props.pageProps.__APOLLO_STATE__) ||
    {};
  return { apollo, html };
}

function resolveRef(apollo, refObj) {
  if (!refObj || typeof refObj !== "object") return null;
  if (typeof refObj.__ref === "string") {
    return apollo[refObj.__ref] || null;
  }
  return refObj;
}

function mapWorkItem(apollo, work) {
  const id = String(work.id || "").trim();
  const authorObj = resolveRef(apollo, work.author);
  const author =
    (authorObj && (authorObj.activityName || authorObj.name)) ? String(authorObj.activityName || authorObj.name).trim() : "";

  const genreLabel = GENRE_LABELS[String(work.genre || "")] || "";
  const statusLabel = work.serialStatus === "COMPLETED" ? "已完结" : "连载中";
  const tags = Array.isArray(work.tagLabels) ? work.tagLabels.filter(Boolean).slice(0, 5) : [];
  const kindParts = [genreLabel, statusLabel, ...tags].filter(Boolean);

  const stats = [];
  if (work.totalReviewPoint != null) stats.push(`★${work.totalReviewPoint}`);
  if (work.totalFollowers != null) stats.push(`${work.totalFollowers} 关注`);
  const epCount = Number(work.publicEpisodeCount || 0);
  if (epCount > 0) stats.push(`全 ${epCount} 话`);

  const introParts = [];
  if (stats.length > 0) introParts.push(stats.join(" · "));
  if (work.catchphrase) introParts.push(String(work.catchphrase).trim());
  if (work.introduction) introParts.push(`\n${String(work.introduction).trim()}`);

  const coverUrl =
    (work.adminCoverImageUrl && String(work.adminCoverImageUrl).trim()) ||
    (work.promotionalImageUrl && String(work.promotionalImageUrl).trim()) ||
    undefined;

  return {
    name: String(work.title || "").trim(),
    author,
    bookUrl: `${BASE_URL}/works/${id}`,
    coverUrl,
    intro: introParts.join("\n").replace("\n\n\n", "\n\n") || undefined,
    kind: [...new Set(kindParts)].join(", ") || undefined,
    lastChapter: epCount > 0 ? `全 ${epCount} 话` : undefined,
    wordCount: formatWordCount(work.totalCharacterCount),
  };
}

function extractWorksFromConnection(apollo, connObj) {
  const out = [];
  const seen = new Set();
  const pushWork = (raw) => {
    const w = resolveRef(apollo, raw);
    if (!w || !w.id || seen.has(String(w.id))) return;
    seen.add(String(w.id));
    const mapped = mapWorkItem(apollo, w);
    if (mapped.name) out.push(mapped);
  };

  if (connObj && typeof connObj === "object") {
    if (Array.isArray(connObj.nodes)) {
      for (const node of connObj.nodes) pushWork(node);
    } else if (Array.isArray(connObj.edges)) {
      for (const edge of connObj.edges) {
        if (edge && edge.node) {
          if (edge.node.work) pushWork(edge.node.work);
          else pushWork(edge.node);
        }
      }
    }
  }
  return out;
}

function queryRanking(ctx, genreSlug, period, page) {
  const p = Math.max(1, Number(page || 1));
  if (p > 1) return [];
  const { apollo } = fetchApolloState(
    ctx,
    `/rankings/${encodeURIComponent(genreSlug || "all")}/${encodeURIComponent(period || "daily")}`
  );
  const root = apollo.ROOT_QUERY || {};
  const rankKey = Object.keys(root).find((k) => k.startsWith("rankedWorks"));
  if (rankKey) {
    const items = extractWorksFromConnection(apollo, root[rankKey]);
    if (items.length > 0) return items;
  }
  // Fallback: collect Work:* entries
  const fallback = [];
  for (const [k, v] of Object.entries(apollo)) {
    if (k.startsWith("Work:") && v && v.id && v.title) {
      fallback.push(mapWorkItem(apollo, v));
    }
  }
  return fallback;
}

function querySearch(ctx, params) {
  const kw = String(params.keyword || "").trim();
  const p = Math.max(1, Number(params.page || 1));
  const query = {
    page: p,
  };
  if (kw) query.q = kw;
  if (params.order) query.order = params.order;
  if (params.genre) query.genre_name = params.genre;
  if (params.status) query.serial_status = params.status;

  const { apollo } = fetchApolloState(ctx, "/search", query);
  const root = apollo.ROOT_QUERY || {};
  const searchKey = Object.keys(root).find((k) => k.startsWith("searchWorks"));
  if (searchKey) {
    return extractWorksFromConnection(apollo, root[searchKey]);
  }
  return [];
}

function parseKakuyomuRef(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return null;
  let m = /kakuyomu\.jp\/works\/(\d+)\/episodes\/(\d+)/i.exec(s);
  if (m) return { kind: "chapter", workId: m[1], episodeId: m[2] };
  m = /kakuyomu\.jp\/works\/(\d+)/i.exec(s);
  if (m) return { kind: "item", workId: m[1] };
  return null;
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

function formatEpisodeHtml(rawBodyHtml, rubyStyle) {
  const html = String(rawBodyHtml || "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "");

  const cleanHtml = processRubyHtml(html, rubyStyle)
    .replace(/<p[^>]*class="[^"]*blank[^"]*"[^>]*>[\s\S]*?<\/p>/gi, "")
    .replace(/<p[^>]*>\s*(?:<br\s*\/?>|\s|&nbsp;)*<\/p>/gi, "")
    .trim();

  let textWork = processRubyHtml(html, rubyStyle === "plain" ? "plain" : "paren")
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
    content: lines.join("\n\n"),
    rawHtml: cleanHtml,
  };
}

export default definePlugin({
  id: "kakuyomu",
  name: "Kakuyomu",
  version: "1.1.0",
  domain: "book",
  baseUrl: BASE_URL,
  group: "日轻 · 原站",
  description:
    "KADOKAWA 旗下 Kakuyomu（カクヨム）原站直连：支持日/周/月/年/累计排行榜、全流派检索与筛选、多级分卷目录解析及原文阅读（支持注音 Ruby 排版）",
  checkKeyword: "転生",
  rateLimit: "4/1000",
  headers: DEFAULT_HEADERS,
  exploreCategories: [
    { title: "综合每日榜", id: "rank:all:daily" },
    { title: "综合每周榜", id: "rank:all:weekly" },
    { title: "综合每月榜", id: "rank:all:monthly" },
    { title: "综合累计榜", id: "rank:all:entire" },
    { title: "异世界奇幻 · 日榜", id: "rank:fantasy:daily" },
    { title: "现代奇幻 · 日榜", id: "rank:action:daily" },
    { title: "恋爱喜剧 · 日榜", id: "rank:romance:daily" },
    { title: "恋爱 · 日榜", id: "rank:love_story:daily" },
    { title: "科幻 SF · 日榜", id: "rank:sf:daily" },
    { title: "推理 · 日榜", id: "rank:mystery:daily" },
    { title: "恐怖 · 日榜", id: "rank:horror:daily" },
  ],
  filters: [
    {
      key: "genre",
      label: "流派",
      type: "select",
      default: "",
      options: [
        { label: "全部流派", value: "" },
        { label: "异世界奇幻", value: GENRE_SLUGS.FANTASY },
        { label: "现代奇幻", value: GENRE_SLUGS.ACTION },
        { label: "科幻 (SF)", value: GENRE_SLUGS.SF },
        { label: "恋爱", value: GENRE_SLUGS.LOVE_STORY },
        { label: "浪漫喜剧", value: GENRE_SLUGS.ROMANCE },
        { label: "现代戏剧", value: GENRE_SLUGS.DRAMA },
        { label: "恐怖", value: GENRE_SLUGS.HORROR },
        { label: "推理", value: GENRE_SLUGS.MYSTERY },
        { label: "历史·时代·传奇", value: GENRE_SLUGS.HISTORY },
        { label: "散文·纪实", value: GENRE_SLUGS.NONFICTION },
      ],
    },
    {
      key: "status",
      label: "连载状态",
      type: "select",
      default: "",
      options: [
        { label: "全部", value: "" },
        { label: "连载中", value: "running" },
        { label: "已完结", value: "completed" },
      ],
    },
    {
      key: "order",
      label: "排序",
      type: "sort",
      default: "weekly_ranking",
      canAscend: false,
      options: [
        { label: "周榜人气", value: "weekly_ranking" },
        { label: "累计人气", value: "popular" },
        { label: "最新更新", value: "last_episode_published_at" },
        { label: "最新发布", value: "published_at" },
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
      ],
    },
  ],
  resolveUrl(ctx, { url }) {
    const ref = parseKakuyomuRef(url);
    if (!ref) return null;

    const { apollo } = fetchApolloState(ctx, `/works/${ref.workId}`);
    const work = apollo[`Work:${ref.workId}`];
    const authorObj = work ? resolveRef(apollo, work.author) : null;
    const bookUrl = `${BASE_URL}/works/${ref.workId}`;
    const title = work ? String(work.title || "").trim() : ref.workId;
    const author =
      authorObj && (authorObj.activityName || authorObj.name)
        ? String(authorObj.activityName || authorObj.name).trim()
        : undefined;

    if (ref.kind === "chapter") {
      return {
        kind: "chapter",
        bookUrl,
        tocUrl: bookUrl,
        chapterUrl: `${BASE_URL}/works/${ref.workId}/episodes/${ref.episodeId}`,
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

    const daily = queryRanking(ctx, "all", "daily", 1).slice(0, 8);
    if (daily.length > 0) {
      sections.push({
        id: "daily-banner",
        title: "综合每日榜",
        subtitle: "Kakuyomu 今日最热门连载",
        style: "banner",
        moreCategoryId: "rank:all:daily",
        items: daily,
      });
    }

    const fantasy = queryRanking(ctx, "fantasy", "daily", 1).slice(0, 12);
    if (fantasy.length > 0) {
      sections.push({
        id: "fantasy-daily",
        title: "异世界奇幻热门",
        subtitle: "异世界奇幻日榜前列",
        style: "scroller",
        moreCategoryId: "rank:fantasy:daily",
        items: fantasy,
      });
    }

    const romance = queryRanking(ctx, "romance", "daily", 1).slice(0, 12);
    if (romance.length > 0) {
      sections.push({
        id: "romance-daily",
        title: "浪漫喜剧热门",
        subtitle: "恋爱喜剧日榜精选",
        style: "scroller",
        moreCategoryId: "rank:romance:daily",
        items: romance,
      });
    }

    const weekly = queryRanking(ctx, "all", "weekly", 1).slice(0, 10);
    if (weekly.length > 0) {
      sections.push({
        id: "weekly-list",
        title: "综合每周榜",
        subtitle: "本周口碑与人气前列",
        style: "list",
        moreCategoryId: "rank:all:weekly",
        items: weekly,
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
      genre: f.genre ? String(f.genre) : "",
      status: f.status ? String(f.status) : "",
      order: rawOrder ? String(rawOrder) : "weekly_ranking",
    });
  },
  explore(ctx, { categoryId, page }) {
    const cat = String(categoryId || "rank:all:daily").trim();
    const m = /^rank:([^:]+):([^:]+)$/.exec(cat);
    if (m) {
      return queryRanking(ctx, m[1], m[2], page);
    }
    return queryRanking(ctx, "all", "daily", page);
  },
  getBookInfo(ctx, { bookUrl }) {
    const ref = parseKakuyomuRef(bookUrl);
    if (!ref) {
      throw new Error(`无法识别的 Kakuyomu 作品地址: ${bookUrl}`);
    }
    const { apollo } = fetchApolloState(ctx, `/works/${ref.workId}`);
    const work = apollo[`Work:${ref.workId}`];
    if (!work) {
      throw new Error(`未找到 Kakuyomu 作品 (${ref.workId})`);
    }
    const mapped = mapWorkItem(apollo, work);
    return {
      ...mapped,
      tocUrl: mapped.bookUrl,
    };
  },
  getToc(ctx, { tocUrl, book }) {
    const ref = parseKakuyomuRef(tocUrl) || parseKakuyomuRef(book && book.bookUrl);
    if (!ref) {
      throw new Error(`无法解析 Kakuyomu 目录地址: ${tocUrl}`);
    }
    const { apollo } = fetchApolloState(ctx, `/works/${ref.workId}`);
    const work = apollo[`Work:${ref.workId}`];
    if (!work) {
      throw new Error(`未找到 Kakuyomu 作品 (${ref.workId})`);
    }

    const chapters = [];
    const tocList = Array.isArray(work.tableOfContentsV2)
      ? work.tableOfContentsV2
      : Array.isArray(work.tableOfContents)
        ? work.tableOfContents
        : [];
    for (const tocRef of tocList) {
      const tocSection = resolveRef(apollo, tocRef);
      if (!tocSection) continue;

      const chHeader = resolveRef(apollo, tocSection.chapter);
      if (chHeader && chHeader.title) {
        chapters.push({
          title: String(chHeader.title).trim(),
          url: "",
          isVolume: true,
        });
      }

      const eps = Array.isArray(tocSection.episodeUnions) ? tocSection.episodeUnions : [];
      for (const epRef of eps) {
        const ep = resolveRef(apollo, epRef);
        if (!ep || !ep.id) continue;
        chapters.push({
          title: String(ep.title || "").trim(),
          url: `${BASE_URL}/works/${ref.workId}/episodes/${ep.id}`,
          updateTime: formatDate(ep.publishedAt),
        });
      }
    }

    return chapters;
  },
  getChapterContent(ctx, { chapterUrl, chapter }) {
    const ref = parseKakuyomuRef(chapterUrl);
    if (!ref || ref.kind !== "chapter") {
      throw new Error(`无法识别的 Kakuyomu 章节地址: ${chapterUrl}`);
    }
    const url = `${BASE_URL}/works/${ref.workId}/episodes/${ref.episodeId}`;
    const resp = ctx.http.get(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) {
      throw new Error(`获取 Kakuyomu 章节正文失败 (HTTP ${resp.status})`);
    }
    const html = String(resp.text || "");
    const bodyHtml = String(ctx.html.selectText(html, "div.widget-episodeBody@html") || "").trim();
    if (!bodyHtml) {
      throw new Error("未能提取章节正文（可能为会员限定或已下架章节）");
    }

    const rubyStyle = String((ctx.settings && ctx.settings.rubyStyle) || "html");
    const formatted = formatEpisodeHtml(bodyHtml, rubyStyle);
    const title = String(
      ctx.html.selectText(html, "p.widget-episodeTitle@text") || (chapter && chapter.title) || ""
    ).trim();

    return {
      title: title || undefined,
      content: formatted.content,
      rawHtml: formatted.rawHtml,
    };
  },
  getComments(ctx, { targetId, detailUrl, bookUrl, chapterUrl, page }) {
    const ref = parseKakuyomuRef(detailUrl || bookUrl || chapterUrl || targetId);
    if (!ref || !ref.workId) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    let apollo = {};
    let html = "";
    try {
      const res = fetchApolloState(
        ctx,
        `/works/${ref.workId}/reviews`,
        pn > 1 ? { page: pn } : undefined
      );
      apollo = res.apollo;
      html = res.html;
    } catch {
      if (pn > 1) return { items: [], hasMore: false };
      const fallback = fetchApolloState(ctx, `/works/${ref.workId}`);
      apollo = fallback.apollo;
      html = fallback.html;
    }

    const seen = new Set();
    const items = [];
    for (const key of Object.keys(apollo)) {
      const entry = apollo[key];
      if (!entry || typeof entry !== "object") continue;
      const tn = String(entry.__typename || "");
      if (!/Review/i.test(tn) && !/Review:/i.test(key)) continue;
      const title = String(entry.title || "").trim();
      const body = String(entry.body || "").trim();
      const content = [title, body].filter(Boolean).join("\n");
      if (!content) continue;
      const rid = String(entry.id || key);
      if (seen.has(rid)) continue;
      seen.add(rid);
      const reviewer = resolveRef(apollo, entry.reviewer || entry.author || entry.user) || {};
      items.push({
        id: rid,
        author: String(reviewer.activityName || reviewer.name || "Kakuyomu 読者").trim(),
        content,
        createdAt: entry.createdAt ? String(entry.createdAt) : undefined,
        likes: Number(entry.totalLikes || entry.likeCount || 0) || 0,
        replyCount: 0,
      });
    }
    const hasNext = /rel="next"|c-pager__item--next/i.test(html) && items.length > 0;
    return {
      items,
      hasMore: hasNext,
    };
  },
});
