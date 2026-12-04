/// <reference path="../types/plugin-sdk.d.ts" />

const WEBTOON_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Referer: "https://www.webtoons.com/",
};

function parseSearchOrExplore(ctx, url) {
  const resp = ctx.http.get(url);
  const pageUrl = resp.url || url;
  const items = ctx.html.selectList(resp.text, "ul.webtoon_list li");
  const out = [];
  for (const itemHtml of items) {
    const title = ctx.html.selectText(itemHtml, ".title@text", pageUrl);
    const comicUrl = ctx.html.selectText(itemHtml, "a@href", pageUrl);
    if (!title || !comicUrl) continue;
    out.push({
      title,
      author: ctx.html.selectText(itemHtml, ".author@text", pageUrl),
      comicUrl,
      coverUrl: ctx.html.selectText(itemHtml, "img@src", pageUrl) || undefined,
      kind: ctx.html.selectText(itemHtml, ".genre@text || .view_count@text", pageUrl) || undefined,
    });
  }
  return out;
}

export default definePlugin({
  id: "webtoon-zh-hant",
  name: "WEBTOON",
  version: "2.1.0",
  domain: "comic",
  baseUrl: "https://www.webtoons.com/zh-hant",
  group: "Webtoon,中文",
  description: "LINE WEBTOON 繁體中文 (Desktop UA + Referer mediaHeaders)",
  checkKeyword: "神之塔",
  rateLimit: "3/1000",
  weight: 85,
  headers: WEBTOON_HEADERS,
  mediaHeaders: WEBTOON_HEADERS,
  exploreCategories: [
    { title: "連載新作", id: "https://www.webtoons.com/zh-hant/originals" },
    { title: "奇幻冒險", id: "https://www.webtoons.com/zh-hant/genres/fantasy?sortOrder=MANA" },
    { title: "愛情", id: "https://www.webtoons.com/zh-hant/genres/romance?sortOrder=MANA" },
    { title: "動作", id: "https://www.webtoons.com/zh-hant/genres/action?sortOrder=MANA" },
    { title: "劇情", id: "https://www.webtoons.com/zh-hant/genres/drama?sortOrder=MANA" },
    { title: "搞笑", id: "https://www.webtoons.com/zh-hant/genres/comedy?sortOrder=MANA" },
    { title: "懸疑驚悚", id: "https://www.webtoons.com/zh-hant/genres/thriller?sortOrder=MANA" },
  ],
  search(ctx, { keyword, page }) {
    const url = `https://www.webtoons.com/zh-hant/search?keyword=${encodeURIComponent(
      keyword || ""
    )}&page=${Math.max(1, Number(page || 1))}`;
    return parseSearchOrExplore(ctx, url);
  },
  explore(ctx, { categoryId, page }) {
    if (Number(page || 1) > 1) return [];
    const target = String(categoryId || "https://www.webtoons.com/zh-hant/originals").trim();
    return parseSearchOrExplore(ctx, target);
  },
  getDetail(ctx, { comicUrl }) {
    const resp = ctx.http.get(comicUrl);
    const base = resp.url || comicUrl;
    const html = resp.text;
    const tocUrl = base + (base.includes("?") ? "&" : "?") + "sort=oldest";
    return {
      title: ctx.html.selectText(html, ".detail_header .subj@text", base),
      author: ctx.html.selectText(html, ".detail_header .author_area@ownText", base),
      comicUrl: base,
      coverUrl:
        ctx.html.selectText(
          html,
          'meta[property="og:image"]@content || .detail_header .thmb img@src',
          base
        ) || undefined,
      intro: ctx.html.selectText(html, ".summary@text", base) || undefined,
      kind: ctx.html.selectText(html, ".detail_header .genre@text", base) || undefined,
      status: ctx.html.selectText(html, ".day_info@text", base) || undefined,
      tocUrl,
      readingDirection: "vertical",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const chapters = [];
    const visited = new Set();
    let currentUrl = tocUrl;
    for (let i = 0; i < 50 && currentUrl && !visited.has(currentUrl); i++) {
      visited.add(currentUrl);
      const resp = ctx.http.get(currentUrl);
      const base = resp.url || currentUrl;
      const items = ctx.html.selectList(resp.text, "ul#_listUl li._episodeItem");
      for (const itemHtml of items) {
        const title = ctx.html.selectText(itemHtml, ".subj span@text || .subj@text", base);
        const url = ctx.html.selectText(itemHtml, "a@href", base);
        if (!title || !url) continue;
        chapters.push({
          title,
          url,
          updateTime: ctx.html.selectText(itemHtml, ".date@text", base) || undefined,
        });
      }
      currentUrl = ctx.html.selectText(
        resp.text,
        '.paginate a[aria-current="true"] + a@href',
        base
      );
    }
    return chapters;
  },
  getPages(ctx, { chapterUrl }) {
    const resp = ctx.http.get(chapterUrl);
    const base = resp.url || chapterUrl;
    const imgs = ctx.html.selectList(resp.text, "#_imageList img._images");
    const list = imgs.length > 0 ? imgs : ctx.html.selectList(resp.text, "#_imageList img");
    const pages = [];
    for (const imgHtml of list) {
      const url = ctx.html.selectText(imgHtml, "img@data-url", base);
      if (url) pages.push(url);
    }
    return pages;
  },
  getComments(ctx, { detailUrl, comicUrl, chapterUrl, page, sort }) {
    const raw = String(chapterUrl || detailUrl || comicUrl || "");
    const titleMatch = /title_no=(\d+)/i.exec(raw);
    if (!titleMatch) return { items: [], total: 0, hasMore: false };
    const epMatch = /episode_no=(\d+)/i.exec(raw);
    const titleNo = titleMatch[1];
    const episodeNo = epMatch ? epMatch[1] : "1";
    const scope = /\/canvas\//i.test(raw) ? "c" : "w";
    const pageId = `${scope}_${titleNo}_${episodeNo}`;
    const pn = Math.max(1, Number(page || 1));
    if (pn > 1) return { items: [], hasMore: false };
    const resp = ctx.http.get(
      `https://www.webtoons.com/p/api/community/v1/page/${encodeURIComponent(pageId)}/posts/search`,
      {
        query: {
          pinRepresentation: "distinct",
          prevSize: 0,
          nextSize: 30,
          sort: sort === "latest" ? "NEWEST" : "TOP",
        },
        headers: Object.assign({}, WEBTOON_HEADERS, {
          "Service-Ticket-Id": "epicom",
          Accept: "application/json",
        }),
      }
    );
    if (!resp.ok) return { items: [], total: 0, hasMore: false };
    const data = resp.json() || {};
    const result = data.result || {};
    const rawPosts = []
      .concat(Array.isArray(result.tops) ? result.tops : [])
      .concat(Array.isArray(result.posts) ? result.posts : []);
    const seen = new Set();
    const items = [];
    for (const p of rawPosts) {
      if (!p || typeof p !== "object") continue;
      const pid = String(p.id || "");
      if (pid && seen.has(pid)) continue;
      if (pid) seen.add(pid);
      const bodyText =
        typeof p.body === "string"
          ? p.body
          : p.body && typeof p.body.contents === "string"
            ? p.body.contents
            : "";
      const content = String(bodyText || "").trim();
      if (!content) continue;
      const authorObj = p.author || p.createdBy || {};
      const author = String(
        authorObj.name || authorObj.username || authorObj.displayName || p.createdByName || "WEBTOON 讀者"
      ).trim();
      items.push({
        id: pid || `wt-${items.length}`,
        author,
        content,
        createdAt: p.createdAt || undefined,
        likes: Number(p.likeCount || p.reactionCount || 0) || 0,
        replyCount: Number(p.childPostCount || p.replyCount || 0) || 0,
      });
    }
    const total = Number(result.activeRootPostCount || result.activePostCount || items.length);
    return { items, total, hasMore: false };
  },
});
