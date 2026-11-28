/// <reference path="../types/plugin-sdk.d.ts" />

const API_URL = "https://www.mdzyapi.com/api.php/provide/vod/";
const PREFERRED_PLAY_FROM = ["modum3u8"];
const PLAY_MEDIA_RE = /\.(m3u8|mp4|mkv|webm)(\?|$)/i;

function stripHtml(raw) {
  if (!raw) return undefined;
  const cleaned = String(raw)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\s*(?:br\s*\/?|\/\s*(?:p|div|li|tr|h[1-6]|blockquote)\s*)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
  return cleaned || undefined;
}

function nonEmpty(v) {
  const s = v == null ? "" : String(v).trim();
  return s || undefined;
}

function fetchCmsJson(ctx, query, label) {
  const resp = ctx.http.get(API_URL, { query });
  if (resp.status === 403) {
    throw new Error(`${label}被上游拒绝 (HTTP 403 Forbidden)`);
  }
  if (resp.status >= 400) {
    throw new Error(`${label}上游返回异常状态 HTTP ${resp.status}`);
  }
  const text = (resp.text || "").trim().replace(/^\uFEFF/, "");
  if (!text) {
    throw new Error(`${label}返回内容为空`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`${label} JSON 解析失败: ${e instanceof Error ? e.message : String(e)}`);
  }
  const code = Number(data.code);
  if (
    Number.isFinite(code) &&
    code !== 1 &&
    code !== 200 &&
    (!Array.isArray(data.list) || data.list.length === 0) &&
    (!Array.isArray(data.class) || data.class.length === 0)
  ) {
    const msg = String(data.msg || "未知错误").trim();
    throw new Error(`${label}上游返回错误 (${code}): ${msg}`);
  }
  return data;
}

function mapSummary(v) {
  const vodId = String(v.vod_id == null ? "" : v.vod_id).trim();
  const title = String(v.vod_name || "").trim();
  if (!vodId || !title) return null;
  return {
    vodId,
    title,
    detailUrl: `${API_URL}?ac=detail&ids=${encodeURIComponent(vodId)}`,
    coverUrl: nonEmpty(v.vod_pic),
    remarks: nonEmpty(v.vod_remarks),
    year: nonEmpty(v.vod_year),
    area: nonEmpty(v.vod_area),
    typeName: nonEmpty(v.type_name),
  };
}

function parsePlayGroups(vodPlayFrom, vodPlayUrl) {
  const rawUrls = String(vodPlayUrl || "").trim();
  if (!rawUrls) return [];
  const fromParts = String(vodPlayFrom || "")
    .split("$$$")
    .map((s) => s.trim());
  const urlGroups = rawUrls.split("$$$");
  const rawGroups = [];

  for (let gIdx = 0; gIdx < urlGroups.length; gIdx++) {
    const name = fromParts[gIdx] || `线路${gIdx + 1}`;
    const episodes = [];
    for (const seg of urlGroups[gIdx].split("#")) {
      const trimmed = seg.trim();
      if (!trimmed) continue;
      const dollar = trimmed.indexOf("$");
      let epName;
      let epUrl;
      if (dollar >= 0) {
        epName = trimmed.slice(0, dollar).trim() || `第${episodes.length + 1}集`;
        epUrl = trimmed.slice(dollar + 1).trim();
      } else {
        epName = `第${episodes.length + 1}集`;
        epUrl = trimmed;
      }
      if (!/^https?:\/\//i.test(epUrl)) continue;
      episodes.push({ name: epName, playUrl: epUrl });
    }
    if (episodes.length > 0) {
      rawGroups.push({ origIdx: gIdx, name, episodes });
    }
  }

  const anyMatch = rawGroups.some((g) => g.episodes.some((ep) => PLAY_MEDIA_RE.test(ep.playUrl)));
  const filtered = rawGroups
    .map((g) => ({
      origIdx: g.origIdx,
      name: g.name,
      episodes: g.episodes.filter((ep) =>
        anyMatch ? PLAY_MEDIA_RE.test(ep.playUrl) : !ep.playUrl.toLowerCase().includes("/share/")
      ),
    }))
    .filter((g) => g.episodes.length > 0);

  const prefRank = new Map(PREFERRED_PLAY_FROM.map((p, i) => [p.toLowerCase(), i]));
  filtered.sort((a, b) => {
    const ra = prefRank.has(a.name.toLowerCase()) ? prefRank.get(a.name.toLowerCase()) : 9999;
    const rb = prefRank.has(b.name.toLowerCase()) ? prefRank.get(b.name.toLowerCase()) : 9999;
    return ra !== rb ? ra - rb : a.origIdx - b.origIdx;
  });

  return filtered.map(({ name, episodes }) => ({ name, episodes }));
}

export default definePlugin({
  id: "moduzy",
  name: "魔都资源 (moduzy)",
  version: "2.0.0",
  domain: "video",
  baseUrl: API_URL,
  group: "影视 · AppleCMS",
  description: "AppleCMS v10 节点，支持搜索、分类浏览、HLS 播放 (modum3u8)",
  checkKeyword: "流浪地球",
  rateLimit: "5/1000",
  weight: 95,
  getCategories(ctx) {
    const data = fetchCmsJson(ctx, { ac: "list", pg: 1 }, "获取分类");
    const out = [];
    for (const c of data.class || []) {
      const id = String(c.type_id == null ? "" : c.type_id).trim();
      const name = String(c.type_name || "").trim();
      if (!id || !name) continue;
      const pid = c.type_pid != null ? String(c.type_pid).trim() : "";
      out.push({
        id,
        name,
        parentId: pid && pid !== "0" ? pid : undefined,
      });
    }
    return out;
  },
  search(ctx, { keyword, page }) {
    const data = fetchCmsJson(
      ctx,
      { ac: "detail", wd: String(keyword || "").trim(), pg: Math.max(1, Number(page || 1)) },
      "关键词搜索"
    );
    return (data.list || []).map(mapSummary).filter(Boolean);
  },
  browse(ctx, { categoryId, page }) {
    const query = { ac: "detail", pg: Math.max(1, Number(page || 1)) };
    const cat = String(categoryId || "").trim();
    if (cat) query.t = cat;
    const data = fetchCmsJson(ctx, query, "分类浏览");
    const items = (data.list || []).map(mapSummary).filter(Boolean);
    const total = data.total != null ? Number(data.total) : undefined;
    const pageCount = data.pagecount != null ? Number(data.pagecount) : undefined;
    return {
      items,
      total: Number.isFinite(total) ? total : undefined,
      pageCount: Number.isFinite(pageCount) ? pageCount : undefined,
    };
  },
  getDetail(ctx, { vodId, detailUrl }) {
    let data;
    if (vodId) {
      data = fetchCmsJson(ctx, { ac: "detail", ids: String(vodId).trim() }, "获取影视详情");
    } else if (detailUrl) {
      const resp = ctx.http.get(detailUrl);
      data = resp.json();
    } else {
      throw new Error("缺少 vodId 或 detailUrl");
    }
    const vod = data && Array.isArray(data.list) ? data.list[0] : null;
    if (!vod) {
      throw new Error("上游未返回该影视的详情条目");
    }
    return {
      id: String(vod.vod_id == null ? vodId || "" : vod.vod_id).trim(),
      title: String(vod.vod_name || "").trim(),
      coverUrl: nonEmpty(vod.vod_pic),
      intro: stripHtml(vod.vod_content) || stripHtml(vod.vod_blurb),
      year: nonEmpty(vod.vod_year),
      area: nonEmpty(vod.vod_area),
      actors: nonEmpty(vod.vod_actor),
      director: nonEmpty(vod.vod_director),
      remarks: nonEmpty(vod.vod_remarks),
      playGroups: parsePlayGroups(vod.vod_play_from, vod.vod_play_url),
    };
  },
});
