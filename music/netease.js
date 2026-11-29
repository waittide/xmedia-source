/// <reference path="../types/plugin-sdk.d.ts" />

const NE_HOST = "https://interfacepc.music.163.com";
const NE_KEY = "e82ckenh8dichen8";
const NE_SEP = "-36cd479b6b5-";
const NE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const NE_LEVELS = ["standard", "higher", "exhigh", "lossless", "hires", "jyeffect", "sky", "jymaster"];

function ensureDeviceState(ctx) {
  const saved = ctx.storage.getJson("ne_device_state");
  if (saved && saved.deviceId) {
    return saved;
  }
  const state = {
    deviceId: ctx.crypto.md5(`xmedia:${Date.now()}:${ctx.crypto.randomBytes(8, "hex")}`),
    osver: "Microsoft-Windows-10-Professional-build-19045-64bit",
  };
  ctx.storage.setJson("ne_device_state", state);
  return state;
}

function buildEapiHeader(ctx, anonymous) {
  const device = ensureDeviceState(ctx);
  const jar = anonymous ? {} : ctx.cookies.getAll(NE_HOST);
  const header = {
    os: "pc",
    appver: "3.1.11",
    deviceId: device.deviceId,
    versioncode: "140",
    osver: device.osver,
    channel: "netease",
    resolution: "1920x1080",
    __csrf: jar.__csrf || "",
    requestId: `${Date.now()}_${Math.floor(Math.random() * 10000)}`,
  };
  for (const k of Object.keys(jar)) {
    if (!Object.prototype.hasOwnProperty.call(header, k)) {
      header[k] = jar[k];
    }
  }
  return header;
}

function cookieHeaderFrom(header) {
  return Object.keys(header)
    .map((k) => `${k}=${header[k]}`)
    .join("; ");
}

function eapiBody(ctx, path, data, header) {
  const payload = Object.assign({}, data || {}, { header });
  const text = JSON.stringify(payload);
  const digest = ctx.crypto.md5(`nobody${path}use${text}md5forencrypt`);
  const plain = `${path}${NE_SEP}${text}${NE_SEP}${digest}`;
  const encryptedHex = ctx.crypto.aesEncrypt({
    mode: "ecb",
    padding: "pkcs7",
    key: NE_KEY,
    data: plain,
    outputEncoding: "hex",
  });
  return `params=${encryptedHex}`;
}

function neApiRaw(ctx, path, data, anonymous = false) {
  if (!/^\/api\/[A-Za-z0-9/_-]+$/.test(path)) {
    throw new Error("网易云接口路径无效");
  }
  const header = buildEapiHeader(ctx, anonymous);
  const body = eapiBody(ctx, path, data, header);
  const url = NE_HOST + path.replace(/^\/api\//, "/eapi/");
  const resp = ctx.http.post(url, {
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: "https://music.163.com/",
      "User-Agent": NE_UA,
      Cookie: cookieHeaderFrom(header),
    },
    body,
  });
  let json = null;
  try {
    json = resp.json();
  } catch {
    json = null;
  }
  if (!json) {
    if (resp.status === 0) {
      throw new Error("无法连接网易云音乐，请检查网络或稍后重试");
    }
    throw new Error(`网易云返回了无法识别的响应（HTTP ${resp.status}），请稍后重试`);
  }
  return json;
}

function neApi(ctx, path, data) {
  const json = neApiRaw(ctx, path, data, false);
  const code = Number(json.code == null ? 200 : json.code);
  if (code === 200) return json;
  if (code === 301 || code === 302 || code === 401) {
    throw new Error("网易云登录已失效，请重新登录");
  }
  if (code === -462 || code === 405) {
    throw new Error("网易云要求安全验证，请先在官方客户端完成验证，再稍后重试");
  }
  const msg = String(json.message || json.msg || "请稍后重试").slice(0, 180);
  throw new Error(`网易云请求失败（${code}）：${msg}`);
}

function hasSession(ctx) {
  const jar = ctx.cookies.getAll(NE_HOST);
  return Boolean(jar.MUSIC_U);
}

function levelFromQuality(quality) {
  const q = String(quality == null ? "" : quality)
    .trim()
    .toLowerCase();
  if (q === "128" || q === "standard") return "standard";
  if (q === "192" || q === "higher") return "higher";
  if (q === "320" || q === "exhigh") return "exhigh";
  if (q === "999" || q === "flac" || q === "lossless") return "lossless";
  if (q === "hires") return "hires";
  return "";
}

function nextLevel(level) {
  if (level === "hires") return "lossless";
  if (level === "lossless") return "exhigh";
  if (level === "exhigh") return "higher";
  if (level === "higher") return "standard";
  return "";
}

function encodeTypeFor(level) {
  if (level === "lossless" || level === "hires" || level === "jymaster" || level === "jyeffect" || level === "sky") {
    return "flac";
  }
  return "mp3";
}

function normalizeCoverUrl(raw) {
  let coverUrl = raw ? String(raw).trim() : null;
  if (coverUrl && coverUrl.startsWith("http://")) {
    coverUrl = "https://" + coverUrl.slice(7);
  }
  return coverUrl || null;
}

function normalizeTrack(song) {
  const artists = song.ar || song.artists || [];
  const album = song.al || song.album || null;
  const coverUrl = normalizeCoverUrl((album && album.picUrl) || song.picUrl);
  const id = String(song.id);
  return {
    id,
    title: String(song.name || ""),
    artists,
    album,
    durationMs: Number(song.dt || song.duration || 0) || undefined,
    coverUrl,
    urlId: id,
    lyricId: id,
  };
}

function normalizePlaylist(pl) {
  const id = String(pl.id || "").trim();
  if (!id) return null;
  const creator = (pl.creator && (pl.creator.nickname || pl.creator.name)) || pl.updateFrequency || "";
  const trackCount = Number(pl.trackCount || pl.track_count || 0) || undefined;
  const playCount = Number(pl.playCount || pl.playcount || pl.play_count || 0) || undefined;
  return {
    itemType: "playlist",
    id: `playlist:${id}`,
    title: String(pl.name || pl.title || ""),
    artist: String(creator || ""),
    album: pl.updateFrequency ? String(pl.updateFrequency) : undefined,
    coverUrl: normalizeCoverUrl(pl.coverImgUrl || pl.picUrl || pl.coverUrl),
    trackCount,
    playCount,
    description: pl.description ? String(pl.description).trim() : undefined,
  };
}

function fetchDailyRecommendTracks(ctx) {
  const json = neApi(ctx, "/api/v3/discovery/recommend/songs", {});
  const songs =
    (json.data && json.data.dailySongs) ||
    json.recommend ||
    [];
  return songs.filter((s) => s && s.id).map(normalizeTrack);
}

function fetchNewSongs(ctx, limit) {
  const json = neApi(ctx, "/api/personalized/newsong", {
    type: "recommend",
    limit: limit || 20,
    areaId: 0,
  });
  const list = json.result || [];
  return list
    .map((entry) => {
      const s = entry && entry.song ? entry.song : entry;
      if (!s || !s.id) return null;
      const track = normalizeTrack(s);
      if (!track.coverUrl && entry && entry.picUrl) {
        track.coverUrl = normalizeCoverUrl(entry.picUrl);
      }
      return track;
    })
    .filter(Boolean);
}

function fetchRecommendedPlaylists(ctx, limit) {
  const json = neApi(ctx, "/api/personalized/playlist", {
    limit: limit || 18,
    total: true,
    n: 1000,
  });
  return ((json.result || [])).map(normalizePlaylist).filter(Boolean);
}

function fetchToplists(ctx) {
  const json = neApi(ctx, "/api/toplist", {});
  return ((json.list || [])).map(normalizePlaylist).filter(Boolean);
}

function fetchUserPlaylists(ctx, userId, limit) {
  if (!userId) return [];
  const json = neApi(ctx, "/api/user/playlist", {
    uid: userId,
    limit: limit || 20,
    offset: 0,
    includeVideo: false,
  });
  return ((json.playlist || [])).map(normalizePlaylist).filter(Boolean);
}

function fetchProfile(ctx) {
  const jar = ctx.cookies.getAll(NE_HOST);
  if (!jar.MUSIC_U && Object.keys(jar).length === 0) {
    return { loggedIn: false, message: "未登录" };
  }
  try {
    const json = neApi(ctx, "/api/w/nuser/account/get", {});
    if (json.account && json.profile) {
      const vipType = Number(json.account.vipType || json.profile.vipType || 0);
      return {
        loggedIn: true,
        userId: String(json.account.id || json.profile.userId || ""),
        nickname: String(json.profile.nickname || ""),
        avatarUrl: json.profile.avatarUrl ? String(json.profile.avatarUrl) : undefined,
        vipLabel: vipType > 0 ? "黑胶 VIP" : undefined,
      };
    }
    return { loggedIn: false, message: "未登录" };
  } catch (e) {
    return { loggedIn: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export default definePlugin({
  id: "netease-eapi",
  name: "网易云音乐",
  version: "2.1.0",
  domain: "music",
  baseUrl: NE_HOST,
  group: "官方",
  description:
    "网易云音乐客户端 eapi 接口：支持扫码/短信/Cookie 登录、首页每日推荐/个人歌单/推荐歌单/全量排行榜、歌曲与歌单搜索，按账号权限播放完整音频",
  checkKeyword: "晴天",
  rateLimit: "2/1000",
  weight: 120,
  headers: {
    "User-Agent": NE_UA,
    Referer: "https://music.163.com/",
  },
  mediaHeaders: {
    "User-Agent": NE_UA,
    Referer: "https://music.163.com/",
  },
  qualities: ["standard", "higher", "exhigh", "lossless", "hires"],
  exploreCategories: [
    { title: "每日推荐", id: "daily" },
    { title: "推荐歌单", id: "recommended_playlists" },
    { title: "全部榜单", id: "toplist" },
    { title: "热歌榜", id: "3778678" },
    { title: "新歌榜", id: "3779629" },
    { title: "飙升榜", id: "19723756" },
    { title: "原创榜", id: "2884035" },
    { title: "新歌速递", id: "newsong" },
  ],
  filters: [
    {
      key: "searchType",
      label: "搜索类型",
      type: "select",
      default: "song",
      options: [
        { label: "单曲", value: "song" },
        { label: "歌单", value: "playlist" },
      ],
    },
  ],
  settings: [
    {
      key: "preferredLevel",
      label: "默认音质",
      type: "select",
      default: "exhigh",
      options: [
        { label: "标准 (128k)", value: "standard" },
        { label: "较高 (192k)", value: "higher" },
        { label: "极高 (320k)", value: "exhigh" },
        { label: "无损 (FLAC)", value: "lossless" },
        { label: "Hi-Res", value: "hires" },
      ],
    },
  ],
  auth: {
    description: "支持网易云音乐 App 扫码、手机号验证码或导入 MUSIC_U Cookie 登录",
    cookieHint: "MUSIC_U=...; __csrf=...",
    refreshes: ["home", "explore", "stream"],
    qrCode: {
      create(ctx) {
        const json = neApiRaw(ctx, "/api/login/qrcode/unikey", { type: 3 }, true);
        if (Number(json.code) !== 200 || !json.unikey) {
          throw new Error("网易云未返回登录二维码，请稍后重试");
        }
        const key = String(json.unikey);
        return {
          key,
          qrUrl: `https://music.163.com/login?codekey=${encodeURIComponent(key)}`,
          message: "请使用网易云音乐 App 扫码确认登录（约 2 分钟有效）",
        };
      },
      poll(ctx, { key }) {
        const json = neApiRaw(ctx, "/api/login/qrcode/client/login", { key, type: 3 }, true);
        const code = Number(json.code);
        if (code === 800) {
          return { status: "expired", message: "二维码已过期，请重新获取" };
        }
        if (code === 801) {
          return { status: "waiting", message: "等待扫码" };
        }
        if (code === 802) {
          return { status: "scanned", message: "已扫码，请在手机上确认" };
        }
        if (code === 803) {
          const profile = fetchProfile(ctx);
          return {
            status: "confirmed",
            message: profile.nickname ? `登录成功：${profile.nickname}` : "登录成功",
            profile,
          };
        }
        return {
          status: "failed",
          message: String(json.message || json.msg || "扫码状态异常，请重新获取二维码"),
        };
      },
    },
    otp: {
      send(ctx, { countryCode, phone }) {
        const cleanPhone = String(phone || "").replace(/[^0-9]/g, "");
        if (!/^1[0-9]{10}$/.test(cleanPhone)) {
          throw new Error("请输入 11 位手机号");
        }
        const ctcode = String(countryCode || "86").replace(/[^0-9]/g, "") || "86";
        const json = neApiRaw(ctx, "/api/sms/captcha/sent", { cellphone: cleanPhone, ctcode }, false);
        if (Number(json.code) !== 200) {
          const msg = String(json.message || json.msg || "发送失败").slice(0, 180);
          throw new Error(`验证码发送失败（${json.code}）：${msg}`);
        }
        return { ok: true, cooldownSecs: 60, message: "验证码已发送，请注意查收短信" };
      },
      verify(ctx, { countryCode, phone, code }) {
        const cleanPhone = String(phone || "").replace(/[^0-9]/g, "");
        const cleanCode = String(code || "").replace(/[^0-9]/g, "");
        if (!/^1[0-9]{10}$/.test(cleanPhone) || !cleanCode) {
          throw new Error("请输入有效的手机号与短信验证码");
        }
        const countrycode = String(countryCode || "86").replace(/[^0-9]/g, "") || "86";
        const json = neApiRaw(
          ctx,
          "/api/login/cellphone",
          { phone: cleanPhone, countrycode, captcha: cleanCode },
          false
        );
        if (Number(json.code) !== 200) {
          const msg = String(json.message || json.msg || "登录失败").slice(0, 180);
          throw new Error(`短信登录失败（${json.code}）：${msg}`);
        }
        const profile = fetchProfile(ctx);
        return {
          ok: profile.loggedIn,
          message: profile.nickname ? `登录成功：${profile.nickname}` : "登录成功",
          profile,
        };
      },
    },
    cookie: {
      hint: "粘贴从网页端或客户端获取的 Cookie（需包含 MUSIC_U=...）",
      login(ctx, { cookie }) {
        ctx.cookies.set(NE_HOST, cookie);
        ctx.cookies.set("https://music.163.com", cookie);
        const profile = fetchProfile(ctx);
        return {
          ok: profile.loggedIn,
          message: profile.loggedIn
            ? `已登录：${profile.nickname || profile.userId || ""}`
            : profile.message || "Cookie 无效或已过期",
          profile,
        };
      },
    },
    getProfile(ctx) {
      return fetchProfile(ctx);
    },
    logout(ctx) {
      try {
        neApiRaw(ctx, "/api/logout", {}, false);
      } catch {
        // Ignore upstream logout failure and clear local credentials anyway.
      }
      ctx.cookies.clear();
      return { ok: true };
    },
  },
  getHome(ctx) {
    const sections = [];
    if (hasSession(ctx)) {
      try {
        const dailyTracks = fetchDailyRecommendTracks(ctx);
        if (dailyTracks.length > 0) {
          sections.push({
            id: "daily",
            title: "每日推荐",
            style: "list",
            moreCategoryId: "daily",
            items: dailyTracks.slice(0, 12),
          });
        }
      } catch {
        // Ignore daily recommendation failures when session lacks access.
      }
      try {
        const profile = fetchProfile(ctx);
        if (profile.loggedIn && profile.userId) {
          const myPlaylists = fetchUserPlaylists(ctx, profile.userId, 16);
          if (myPlaylists.length > 0) {
            sections.push({
              id: "user_playlists",
              title: "我的歌单",
              style: "scroller",
              items: myPlaylists,
            });
          }
        }
      } catch {
        // Ignore user playlist failures.
      }
    }

    try {
      const recPlaylists = fetchRecommendedPlaylists(ctx, 16);
      if (recPlaylists.length > 0) {
        sections.push({
          id: "recommended_playlists",
          title: "推荐歌单",
          style: "scroller",
          moreCategoryId: "recommended_playlists",
          items: recPlaylists,
        });
      }
    } catch {
      // Ignore recommended playlist failures.
    }

    try {
      const toplists = fetchToplists(ctx);
      if (toplists.length > 0) {
        sections.push({
          id: "toplist",
          title: "官方排行榜",
          style: "scroller",
          moreCategoryId: "toplist",
          items: toplists.slice(0, 20),
        });
      }
    } catch {
      // Ignore toplist failures.
    }

    try {
      const newSongs = fetchNewSongs(ctx, 12);
      if (newSongs.length > 0) {
        sections.push({
          id: "newsong",
          title: "新歌速递",
          style: "list",
          moreCategoryId: "newsong",
          items: newSongs,
        });
      }
    } catch {
      // Ignore new song failures.
    }

    return sections;
  },
  search(ctx, { keyword, page, limit, filters }) {
    const kw = String(keyword == null ? "" : keyword).trim();
    if (!kw) return [];
    const size = Number(limit) > 0 ? Number(limit) : 20;
    const pg = Number(page) > 0 ? Number(page) : 1;
    const searchType = filters && filters.searchType ? String(filters.searchType) : "song";
    if (searchType === "playlist") {
      const json = neApi(ctx, "/api/cloudsearch/pc", {
        s: kw,
        type: 1000,
        limit: size,
        offset: (pg - 1) * size,
        total: true,
      });
      const playlists = (json.result && json.result.playlists) || [];
      return playlists.map(normalizePlaylist).filter(Boolean);
    }
    const json = neApi(ctx, "/api/cloudsearch/pc", {
      s: kw,
      type: 1,
      limit: size,
      offset: (pg - 1) * size,
      total: true,
    });
    const songs = (json.result && json.result.songs) || [];
    return songs.filter((s) => s && s.id).map(normalizeTrack);
  },
  explore(ctx, { categoryId, page, limit }) {
    const rawId = String(categoryId || "3778678").trim();
    const pg = Number(page) > 0 ? Number(page) : 1;
    const size = Number(limit) > 0 ? Number(limit) : 50;
    const start = (pg - 1) * size;

    if (rawId === "daily") {
      if (!hasSession(ctx)) {
        return fetchNewSongs(ctx, size).slice(start, start + size);
      }
      return fetchDailyRecommendTracks(ctx).slice(start, start + size);
    }
    if (rawId === "newsong") {
      return fetchNewSongs(ctx, Math.min(100, pg * size)).slice(start, start + size);
    }
    if (rawId === "recommended_playlists") {
      return fetchRecommendedPlaylists(ctx, Math.min(60, pg * size)).slice(start, start + size);
    }
    if (rawId === "toplist") {
      return fetchToplists(ctx).slice(start, start + size);
    }

    const id = rawId.startsWith("playlist:") ? rawId.slice("playlist:".length).trim() : rawId;
    if (!/^[0-9]+$/.test(id)) return [];
    const json = neApi(ctx, "/api/v6/playlist/detail", { id, n: 1000 });
    const tracks = (json.playlist && json.playlist.tracks) || [];
    return tracks
      .slice(start, start + size)
      .filter((s) => s && s.id)
      .map(normalizeTrack);
  },
  resolveUrl(ctx, { url }) {
    const raw = String(url || "").trim();
    const songMatch = raw.match(/music\.163\.com\/(?:#\/)?song\?(?:[^#]*&)?id=(\d+)/i);
    if (songMatch) {
      return { kind: "track", id: songMatch[1] };
    }
    const plMatch = raw.match(/music\.163\.com\/(?:#\/)?playlist\?(?:[^#]*&)?id=(\d+)/i);
    if (plMatch) {
      return { kind: "category", id: `playlist:${plMatch[1]}` };
    }
    return null;
  },
  getStream(ctx, { id, urlId, quality }) {
    const songId = String(urlId || id || "").trim();
    if (!songId || !/^[0-9]+$/.test(songId)) {
      throw new Error("无效的歌曲编号");
    }
    const requested =
      levelFromQuality(quality) || levelFromQuality(ctx.settings.preferredLevel) || "exhigh";

    let level = NE_LEVELS.includes(requested) ? requested : "exhigh";
    let last = null;
    let attempts = 0;
    const maxAttempts = hasSession(ctx) ? 3 : 2;

    while (level && attempts < maxAttempts) {
      attempts += 1;
      const json = neApi(ctx, "/api/song/enhance/player/url/v1", {
        ids: `[${songId}]`,
        level,
        encodeType: encodeTypeFor(level),
      });
      const item = (json.data && json.data[0]) || {};
      last = item;
      if (item.url && !item.freeTrialInfo) {
        return {
          url: String(item.url),
          format: item.type ? String(item.type) : undefined,
          bitrate: Number(item.br || 0) || undefined,
          expiresInSecs: Number(item.expi || 0) || undefined,
        };
      }
      level = nextLevel(level);
    }

    const reason =
      last && last.freeTrialInfo
        ? "该歌曲仅提供试听片段，未返回完整音频"
        : "当前账号无该歌曲播放权限或暂无可用音频";
    throw new Error(`网易云：${reason}`);
  },
  getLyrics(ctx, { id, lyricId }) {
    const songId = String(lyricId || id || "").trim();
    if (!songId || !/^[0-9]+$/.test(songId)) return null;
    const json = neApi(ctx, "/api/song/lyric", { id: songId, lv: -1, kv: -1, tv: -1 });
    const lyric = (json.lrc && json.lrc.lyric) || "";
    const translatedLyric = (json.tlyric && json.tlyric.lyric) || null;
    if (!lyric) return null;
    return { lyric, translatedLyric };
  },
});
