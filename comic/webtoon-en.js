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
  id: "webtoon-en",
  name: "WEBTOON (EN)",
  version: "2.0.0",
  domain: "comic",
  baseUrl: "https://www.webtoons.com/en",
  group: "Webtoon,EN",
  description: "LINE WEBTOON English (Desktop UA + Referer mediaHeaders)",
  checkKeyword: "tower of god",
  rateLimit: "3/1000",
  weight: 90,
  headers: WEBTOON_HEADERS,
  mediaHeaders: WEBTOON_HEADERS,
  exploreCategories: [
    { title: "Originals", id: "https://www.webtoons.com/en/originals" },
    { title: "Fantasy", id: "https://www.webtoons.com/en/genres/fantasy?sortOrder=MANA" },
    { title: "Action", id: "https://www.webtoons.com/en/genres/action?sortOrder=MANA" },
    { title: "Drama", id: "https://www.webtoons.com/en/genres/drama?sortOrder=MANA" },
    { title: "Romance", id: "https://www.webtoons.com/en/genres/romance?sortOrder=MANA" },
    { title: "Comedy", id: "https://www.webtoons.com/en/genres/comedy?sortOrder=MANA" },
    { title: "Thriller", id: "https://www.webtoons.com/en/genres/thriller?sortOrder=MANA" },
  ],
  search(ctx, { keyword, page }) {
    const url = `https://www.webtoons.com/en/search?keyword=${encodeURIComponent(
      keyword || ""
    )}&page=${Math.max(1, Number(page || 1))}`;
    return parseSearchOrExplore(ctx, url);
  },
  explore(ctx, { categoryId, page }) {
    if (Number(page || 1) > 1) return [];
    const target = String(categoryId || "https://www.webtoons.com/en/originals").trim();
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
});
