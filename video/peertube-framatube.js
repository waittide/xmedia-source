/// <reference path="../types/plugin-sdk.d.ts" />

const HOST = "https://framatube.org";

function formatDuration(seconds) {
  const s = Number(seconds || 0);
  if (!s) return undefined;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

function mapVideoItem(v) {
  const uuid = String(v.uuid || "");
  return {
    vodId: uuid,
    title: String(v.name || ""),
    detailUrl: `${HOST}/api/v1/videos/${encodeURIComponent(uuid)}`,
    coverUrl: v.thumbnailPath ? `${HOST}${v.thumbnailPath}` : undefined,
    remarks: formatDuration(v.duration),
    year: v.publishedAt ? String(v.publishedAt).slice(0, 4) : undefined,
    typeName: v.category && v.category.label ? String(v.category.label) : undefined,
  };
}

export default definePlugin({
  id: "peertube-framatube",
  name: "PeerTube",
  version: "2.3.0",
  domain: "video",
  baseUrl: HOST,
  group: "影视 · 开源公共",
  description: "PeerTube v1 REST API，支持分类、搜索、HLS/fMP4 与字幕流",
  checkKeyword: "blender",
  rateLimit: "5/1000",
  coverAspect: "16:9",
  weight: 90,
  headers: {
    "User-Agent": "xmedia/0.1.0",
    Accept: "application/json",
  },
  getCategories(ctx) {
    const map = ctx.http.get(`${HOST}/api/v1/videos/categories`).json();
    return Object.keys(map || {}).map((k) => ({ id: k, name: String(map[k]) }));
  },
  search(ctx, { keyword, page }) {
    const start = (Math.max(1, Number(page || 1)) - 1) * 20;
    const data = ctx.http
      .get(`${HOST}/api/v1/search/videos`, {
        query: { search: keyword, count: 20, start },
      })
      .json();
    return ((data && data.data) || []).map(mapVideoItem);
  },
  browse(ctx, { categoryId, page }) {
    const start = (Math.max(1, Number(page || 1)) - 1) * 20;
    const query = { count: 20, start };
    if (categoryId) query.categoryOneOf = categoryId;
    const data = ctx.http.get(`${HOST}/api/v1/videos`, { query }).json();
    const items = ((data && data.data) || []).map(mapVideoItem);
    const total = data && data.total != null ? Number(data.total) : undefined;
    return {
      items,
      total: Number.isFinite(total) ? total : undefined,
      pageCount: Number.isFinite(total) ? Math.max(1, Math.ceil(total / 20)) : undefined,
    };
  },
  getDetail(ctx, { vodId, detailUrl }) {
    const url = detailUrl || `${HOST}/api/v1/videos/${encodeURIComponent(String(vodId || ""))}`;
    const v = ctx.http.get(url).json();
    const uuid = String(v.uuid || vodId || "");
    const hasStream = Boolean(
      (v.streamingPlaylists && v.streamingPlaylists[0] && v.streamingPlaylists[0].playlistUrl) ||
        (v.files && v.files.length > 0) ||
        (v.streamingPlaylists &&
          v.streamingPlaylists[0] &&
          v.streamingPlaylists[0].files &&
          v.streamingPlaylists[0].files.length > 0),
    );
    const playUrl = uuid
      ? `${HOST}/api/v1/videos/${encodeURIComponent(uuid)}`
      : url;
    const playGroups = hasStream
      ? [
          {
            name: "默认线路",
            episodes: [{ name: String(v.name || "播放"), playUrl }],
          },
        ]
      : [];
    return {
      id: uuid,
      title: String(v.name || ""),
      coverUrl: v.thumbnailPath ? `${HOST}${v.thumbnailPath}` : undefined,
      intro: v.description ? String(v.description) : undefined,
      director: v.account && v.account.displayName ? String(v.account.displayName) : undefined,
      year: v.publishedAt ? String(v.publishedAt).slice(0, 4) : undefined,
      remarks: v.category && v.category.label ? String(v.category.label) : undefined,
      playGroups,
    };
  },
  getPlayInfo(ctx, { playUrl, quality }) {
    const raw = String(playUrl || "").trim();
    if (!raw) throw new Error("缺少 PeerTube 播放地址");
    if (!/\/api\/v1\/videos\/[^/?#]+$/i.test(raw)) {
      return {
        streamUrl: raw,
        streamType: /\.m3u8(?:\?|$)/i.test(raw) ? "hls" : "mp4",
      };
    }
    const v = ctx.http.get(raw).json() || {};
    const hlsPlaylist =
      (v.streamingPlaylists && v.streamingPlaylists[0] && v.streamingPlaylists[0].playlistUrl) || "";
    const allFiles = [];
    if (Array.isArray(v.files)) {
      for (const f of v.files) allFiles.push(f);
    }
    if (
      v.streamingPlaylists &&
      v.streamingPlaylists[0] &&
      Array.isArray(v.streamingPlaylists[0].files)
    ) {
      for (const f of v.streamingPlaylists[0].files) allFiles.push(f);
    }

    const byRes = new Map();
    for (const f of allFiles) {
      if (!f || !f.fileUrl) continue;
      const resId = Number(f.resolution && f.resolution.id);
      const key = Number.isFinite(resId) && resId > 0 ? String(resId) : String((f.resolution && f.resolution.label) || "default");
      const label = String((f.resolution && f.resolution.label) || (resId > 0 ? `${resId}p` : "默认"));
      if (!byRes.has(key)) {
        byRes.set(key, {
          id: key,
          rank: Number.isFinite(resId) ? resId : 0,
          label,
          url: String(f.fileUrl),
        });
      }
    }
    const fileVariants = Array.from(byRes.values()).sort((a, b) => b.rank - a.rank);

    const qualities = [];
    if (hlsPlaylist) {
      qualities.push({ id: "auto", label: "自动 (HLS)" });
    }
    for (const variant of fileVariants) {
      qualities.push({ id: variant.id, label: variant.label });
    }

    const reqQuality = String(quality || "").trim();
    if (reqQuality && reqQuality !== "auto") {
      const matched = fileVariants.find((item) => item.id === reqQuality || item.label === reqQuality);
      if (matched) {
        return {
          streamUrl: matched.url,
          streamType: "mp4",
          quality: matched.id,
          qualities,
        };
      }
    }

    if (hlsPlaylist) {
      return {
        streamUrl: String(hlsPlaylist),
        streamType: "hls",
        quality: "auto",
        qualities,
      };
    }

    if (fileVariants.length > 0) {
      return {
        streamUrl: fileVariants[0].url,
        streamType: "mp4",
        quality: fileVariants[0].id,
        qualities,
      };
    }

    throw new Error("该 PeerTube 视频暂无可播放流地址");
  },
  getComments(ctx, { targetId, detailUrl, playUrl, page, sort }) {
    let uuid = String(targetId || "").trim();
    if (!uuid) {
      const m = /\/videos\/([^/?#]+)/i.exec(String(detailUrl || playUrl || ""));
      if (m) uuid = decodeURIComponent(m[1]);
    }
    if (!uuid) return { items: [], total: 0, hasMore: false };
    const pn = Math.max(1, Number(page || 1));
    const start = (pn - 1) * 20;
    const data = ctx.http
      .get(`${HOST}/api/v1/videos/${encodeURIComponent(uuid)}/comment-threads`, {
        query: {
          count: 20,
          start,
          sort: sort === "latest" ? "-createdAt" : "-totalReplies",
        },
      })
      .json();
    const list = Array.isArray(data && data.data) ? data.data : [];
    const stripHtml = (s) =>
      String(s || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .trim();
    const items = list
      .filter((c) => c && !c.isDeleted)
      .map((c) => {
        const acct = c.account || {};
        const av = acct.avatars && acct.avatars[0] && acct.avatars[0].path;
        return {
          id: String(c.id || ""),
          author: String(acct.displayName || acct.name || "PeerTube User"),
          avatarUrl: av ? `${HOST}${av}` : undefined,
          content: stripHtml(c.text),
          createdAt: c.createdAt ? String(c.createdAt) : undefined,
          likes: 0,
          replyCount: Number(c.totalReplies || 0),
        };
      })
      .filter((c) => c.content);
    const total = Number((data && data.total) || items.length);
    return {
      items,
      total,
      hasMore: start + list.length < total,
    };
  },
});
