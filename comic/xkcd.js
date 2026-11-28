/// <reference path="../types/plugin-sdk.d.ts" />

function parseArchiveItems(html, keyword, page) {
  const q = String(keyword || "").trim().toLowerCase();
  const pg = Math.max(1, Number(page || 1));
  const re = /<a href="\/(\d+)\/"[^>]*title="([^"]*)"[^>]*>([^<]+)<\/a>/g;
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const num = m[1];
    const date = m[2];
    const title = m[3]
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    if (!q || title.toLowerCase().includes(q) || num === q) {
      out.push({
        title: `#${num} ${title}`,
        author: "Randall Munroe",
        comicUrl: `https://xkcd.com/${num}/info.0.json`,
        intro: date,
      });
    }
  }
  const start = (pg - 1) * 20;
  return out.slice(start, start + 20);
}

export default definePlugin({
  id: "xkcd",
  name: "XKCD",
  version: "2.0.0",
  domain: "comic",
  baseUrl: "https://xkcd.com",
  group: "Webcomic,EN",
  description: "XKCD Official Archive & JSON API",
  checkKeyword: "Plate",
  weight: 80,
  headers: {
    "User-Agent": "xmedia/0.1.0",
  },
  mediaHeaders: {
    "User-Agent": "xmedia/0.1.0",
  },
  exploreCategories: [{ title: "Latest", id: "latest" }],
  search(ctx, { keyword, page }) {
    const html = ctx.http.get("https://xkcd.com/archive/").text;
    return parseArchiveItems(html, keyword, page);
  },
  explore(ctx, { page }) {
    const html = ctx.http.get("https://xkcd.com/archive/").text;
    return parseArchiveItems(html, "", page);
  },
  getDetail(ctx, { comicUrl }) {
    const data = ctx.http.get(comicUrl).json();
    return {
      title: String(data.safe_title || data.title || ""),
      comicUrl,
      tocUrl: comicUrl,
      author: "Randall Munroe",
      coverUrl: data.img ? String(data.img) : undefined,
      intro: data.alt ? String(data.alt) : undefined,
      readingDirection: "ltr",
    };
  },
  getChapters(ctx, { tocUrl }) {
    const data = ctx.http.get(tocUrl).json();
    return [
      {
        title: `#${data.num} - ${data.safe_title || data.title}`,
        url: `https://xkcd.com/${data.num}/info.0.json`,
        updateTime: `${data.year}-${data.month}-${data.day}`,
      },
    ];
  },
  getPages(ctx, { chapterUrl }) {
    const data = ctx.http.get(chapterUrl).json();
    return data && data.img ? [String(data.img)] : [];
  },
});
