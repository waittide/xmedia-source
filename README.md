# xmedia-sources

xmedia 的外部数据源仓库，按领域分目录维护。主程序不再内置任何默认源，也不会在启动时自动导入，全部按需通过 JSON 手动导入。

## 导入方式

在 xmedia 中进入对应领域 →「设置」→「来源」→ 鼠标移到「导入」→「导入 JSON」（或「粘贴」），选择本仓库中的 JSON 文件即可。重复导入同一个源会按 `sourceUrl` 覆盖更新。

## 目录结构

```text
comic/
  public.json      # 公开漫画源（5 条）
  nhentai.json     # nhentai（R18）
  h-comic.json     # H-Comic（R18）
  picacomic.json   # 哔咔漫画（R18，需登录）
music/
  public.json      # 公开音乐源（4 条）
video/
  public.json      # 公开影视源（6 条）
```

## 源清单

### 漫画（`comic/`）

| 文件 | 名称 | 分组 | 说明 |
| --- | --- | --- | --- |
| `comic/public.json` | MangaDex (EN) | `Manga,EN` | MangaDex v5 REST API（英文） |
| `comic/public.json` | MangaDex (中文) | `Manga,中文` | MangaDex v5 REST API（简体/繁体中文） |
| `comic/public.json` | WEBTOON (EN) | `Webtoon,EN` | LINE WEBTOON 英文站 |
| `comic/public.json` | WEBTOON (繁體中文) | `Webtoon,中文` | LINE WEBTOON 繁體中文站 |
| `comic/public.json` | XKCD | `Webcomic,EN` | XKCD 官方归档与 JSON API |
| `comic/nhentai.json` | nhentai | `R18` | nhentai 官方 REST API v2，无需登录；匿名访问有速率限制 |
| `comic/h-comic.json` | H-Comic | `R18` | H-Comic 中文成人漫画，解析 SvelteKit `__data.json` |
| `comic/picacomic.json` | 哔咔漫画 | `R18` | 哔咔漫画 App API（HMAC-SHA256 签名），**需要登录** |

### 音乐（`music/`）

| 文件 | 名称 | 分组 | 说明 |
| --- | --- | --- | --- |
| `music/public.json` | GDStudio Music API (网易云) | `综合音乐` | GDStudio 公开聚合接口（netease 通道），支持搜索、最高 320k/FLAC、封面与 LRC 歌词 |
| `music/public.json` | Audius Public API | `独立 / 电子` | Audius 公开 REST API，免密钥支持热门榜、搜索、封面与完整 MP3 流 |
| `music/public.json` | Internet Archive Audio | `公版 / 古典` | Internet Archive 公开音频库，支持搜索、详情与完整 MP3 流 |
| `music/public.json` | iTunes Search + LRCLIB | `国际曲库 / 歌词` | Apple iTunes 搜索（封面 + 30s M4A 试听）配合 LRCLIB 同步歌词 |

### 影视（`video/`）

| 文件 | 名称 | 分组 | 说明 |
| --- | --- | --- | --- |
| `video/public.json` | 爱坤资源 (ikunzy) | `影视 · AppleCMS` | AppleCMS v10 节点，支持搜索、分类浏览、HLS 播放 |
| `video/public.json` | 魔都资源 (moduzy) | `影视 · AppleCMS` | AppleCMS v10 节点，支持搜索、分类浏览、HLS 播放 |
| `video/public.json` | 索尼资源 (suoniapi) | `影视 · AppleCMS` | AppleCMS v10 节点，支持分类与列表浏览及 HLS 播放 |
| `video/public.json` | 樱花资源 (apiyhzy) | `影视 · AppleCMS` | AppleCMS v10 节点，支持分类与列表浏览及 HLS 播放 |
| `video/public.json` | PeerTube (Framatube) | `影视 · 开源公共` | PeerTube v1 REST API，支持分类、搜索、HLS/fMP4 与字幕流 |
| `video/public.json` | Internet Archive Video | `影视 · 开源公共` | Internet Archive 公共领域影视，支持集合浏览、搜索与 Range MP4 直连 |

## R18 源内容过滤

所有 R18 漫画源均在请求与结果两层自动排除涉及未成年人的内容：

- nhentai：搜索与发现请求附加 `-tag:lolicon -tag:shotacon -tag:toddlercon`，结果再按标签 ID 二次过滤。
- H-Comic：按标签名过滤 `lolicon` / `shotacon` / `toddlercon`。
- 哔咔：按分类与标签过滤含 `蘿莉` / `萝莉` / `正太` / `幼女` / `幼童` / `loli` / `shota` 的作品。

## 哔咔漫画登录

1. 导入 `comic/picacomic.json`。
2. 在「来源」列表中打开该源的登录面板，填写哔咔账号（邮箱或用户名）和密码，点击「登录」。
3. 令牌保存在源的缓存中；失效（401）时会用已保存的账号自动重新登录。

## 未收录

| 站点 | 原因 |
| --- | --- |
| hanime1.me | 全站启用 Cloudflare 托管质询（`cf-mitigated: challenge`），没有可用的公开接口，不做绕过 |
| alicesw.com | 站点分类与内容包含对未成年人的性描写，不提供该站的数据源 |

## 验证记录

- 2026-11-23：nhentai、H-Comic 在 xmedia 源引擎中完整跑通 发现 → 搜索 → 详情 → 目录 → 图片列表。
- 2026-11-23：哔咔在 xmedia 源引擎中验证签名请求可达（错误账号返回 `invalid email or password`，即签名与时间校验通过）；登录后的完整流程需用真实账号验证。
- 2026-11-23：迁移原 xmedia 内置公开漫画、音乐、影视源至 `comic/public.json`、`music/public.json`、`video/public.json`。
