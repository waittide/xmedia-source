/// <reference path="../types/plugin-sdk.d.ts" />

const DEFAULT_API_BASE = "https://api.dandanplay.net";

function normalizeBaseUrl(raw) {
  const s = String(raw || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(s)) return DEFAULT_API_BASE;
  return s;
}

function buildDandanHeaders(ctx, apiPath) {
  const headers = {
    "User-Agent": "xmedia/0.1.17",
    Accept: "application/json",
  };
  const appId = String((ctx.settings && ctx.settings.appId) || "").trim();
  const appSecret = String((ctx.settings && ctx.settings.appSecret) || "").trim();
  if (appId && appSecret) {
    const ts = Math.floor(Date.now() / 1000);
    const sig = ctx.crypto.sha256(`${appId}${ts}${apiPath}${appSecret}`, "utf8", "base64");
    headers["X-AppId"] = appId;
    headers["X-Timestamp"] = String(ts);
    headers["X-Signature"] = sig;
  }
  return headers;
}

function dandanGetJson(ctx, apiPath, query) {
  const base = normalizeBaseUrl(ctx.settings && ctx.settings.apiBase);
  const url = `${base}${apiPath}`;
  const resp = ctx.http.get(url, {
    query,
    headers: buildDandanHeaders(ctx, apiPath),
  });
  let data = null;
  try {
    data = resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const detail = (data && (data.errorMessage || data.message)) || `HTTP ${resp.status}`;
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        `弹幕服务鉴权失败（${detail}）。若使用弹弹play 官方接口请在插件设置填写 AppId / AppSecret，或切换为自建免鉴权弹幕 API 地址`,
      );
    }
    throw new Error(`弹幕服务请求失败（${detail}）`);
  }
  return data || {};
}

export default definePlugin({
  id: "danmaku-dandanplay",
  name: "弹弹play / 通用弹幕库",
  version: "1.0.0",
  domain: "video",
  baseUrl: DEFAULT_API_BASE,
  group: "弹幕 · 第三方插件",
  description:
    "纯弹幕匹配插件（兼容弹弹play Open API v2 及自建弹幕服务协议），支持为本地视频和无弹幕在线影视源按标题搜索并加载弹幕",
  checkKeyword: "葬送的芙莉莲",
  rateLimit: "3/1000",
  weight: 50,
  headers: {
    "User-Agent": "xmedia/0.1.17",
    Accept: "application/json",
  },
  settings: [
    {
      key: "apiBase",
      label: "弹幕 API 地址",
      type: "text",
      default: DEFAULT_API_BASE,
      placeholder: "https://api.dandanplay.net 或自建兼容服务地址",
      description: "默认使用弹弹play 官方地址，也可填写任意兼容 /api/v2/search/episodes 与 /api/v2/comment/{id} 的自建弹幕服务",
    },
    {
      key: "appId",
      label: "AppId（官方接口必填，自建可留空）",
      type: "text",
      default: "",
      placeholder: "留空则不附加 X-Signature 签名",
    },
    {
      key: "appSecret",
      label: "AppSecret（官方接口必填，自建可留空）",
      type: "password",
      default: "",
    },
    {
      key: "withRelated",
      label: "包含关联平台弹幕（B站/巴哈等）",
      type: "switch",
      default: true,
    },
  ],
  searchDanmaku(ctx, { keyword, title, episode }) {
    const anime = String(keyword || title || "").trim();
    if (!anime) return [];
    const query = { anime };
    const epStr = String(episode || "").trim();
    if (epStr && /^\d+$/.test(epStr)) {
      query.episode = epStr;
    }
    const data = dandanGetJson(ctx, "/api/v2/search/episodes", query);
    const animes = Array.isArray(data.animes) ? data.animes : [];
    const out = [];
    for (const a of animes) {
      const animeTitle = String((a && a.animeTitle) || "").trim();
      const typeDesc = String((a && a.typeDescription) || "").trim() || "弹弹play";
      const eps = Array.isArray(a && a.episodes) ? a.episodes : [];
      for (const ep of eps) {
        if (!ep || ep.episodeId == null) continue;
        out.push({
          danmakuId: String(ep.episodeId),
          title: animeTitle || anime,
          episodeTitle: String(ep.episodeTitle || "").trim() || undefined,
          sourceName: typeDesc,
        });
        if (out.length >= 50) return out;
      }
    }
    return out;
  },
  getDanmaku(ctx, { danmakuId }) {
    const epId = String(danmakuId || "").trim();
    if (!epId) return { items: [], sourceLabel: "弹弹play" };
    const withRelated = ctx.settings && ctx.settings.withRelated === false ? "false" : "true";
    const apiPath = `/api/v2/comment/${encodeURIComponent(epId)}`;
    const data = dandanGetJson(ctx, apiPath, {
      withRelated,
      chConvert: 1,
    });
    const comments = Array.isArray(data.comments) ? data.comments : [];
    return {
      sourceLabel: "弹弹play",
      items: comments,
    };
  },
});
