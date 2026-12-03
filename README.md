# xmedia-source

xmedia 的外部插件仓库（**Plugin v2 JavaScript 模块**）：按书籍、漫画、音乐、影视四个领域分目录维护，每个 `.js` 文件对应一个独立的 ES2023 模块插件（`export default definePlugin({ ... })`）。支持通过仓库根目录 [`index.min.json`](./index.min.json) 在 xmedia「插件市场」中订阅、校验 SHA-256 并一键安装或更新，亦支持手动导入单个 `.js` 文件。

完整 SDK 类型声明见 [`types/plugin-sdk.d.ts`](./types/plugin-sdk.d.ts)，各插件通过顶部的 `/// <reference path="../types/plugin-sdk.d.ts" />` 获得完整类型提示。

## 仓库订阅地址

在 XMedia 插件管理点击「插件市场」，默认已内置（或可手动添加）以下订阅索引 URL：

```text
https://raw.githubusercontent.com/waittide/xmedia-source/main/index.min.json
```

## 插件清单

### 书籍（`book/`，9 个）

| 文件 | 插件 | 说明 |
| --- | --- | --- |
| `book/guangyu.js` | 光遇聚合 | 晴天光遇聚合书源，支持分组设置面板、线路自动切换、`x:/t:/m:/d:书名@来源` 快捷搜索及账号密码 / Cookie 契约化登录 |
| `book/alicesw.js` | 爱丽丝书屋 | 爱丽丝书屋官方 REST API v1（R18），支持多栏组件化发现首页 (`getHome`)、分类与升降序筛选 (`filters`)、链接直达解析 (`resolveUrl`)、图形验证码账号密码登录及 Token 自动续期 |
| `book/novelia.js` | 轻小说机翻机器人 | 轻小说机翻机器人（AutoNovel / `n.novelia.cc`）官方 REST API，支持多平台网络小说检索与筛选、成为小说家排行榜、多引擎译文（Sakura/GPT/有道/百度）与中日双语对照、账号密码登录（Token 自动续期）及云端阅读历史与收藏 |
| `book/esjzone.js` | ESJ Zone | ESJ Zone 轻小说站（`esjzone.cc` / `one` / `me`），支持分类与 8 维排序筛选、关键词与标签搜索、多栏发现首页、账号密码（JinJing 令牌）与 Cookie 登录、个人收藏书架、多级分卷/折叠目录解析及正文清洗 |
| `book/pixiv-novel.js` | Pixiv 小说 | Pixiv 小说官方 Ajax REST API，支持单篇与系列连载自动展开目录、每日排行/热门系列发现首页、多语言/原创/R18 筛选、Pixiv 专属注音与插图排版及 `PHPSESSID` Cookie 登录 |
| `book/syosetu.js` | 成为小说家吧 (Syosetu) | 小説家になろう官方 JSON API + 原站直连，支持日/周/月/综合排行榜、全流派与完结状态筛选、自动翻页目录与日文原文阅读（支持注音 Ruby 与作者前后记开关） |
| `book/kakuyomu.js` | Kakuyomu | KADOKAWA 旗下 Kakuyomu 原站直连，支持多维排行榜、全流派检索与筛选、多级分卷目录解析与原文阅读 |
| `book/wikisource-zh.js` | 中文维基文库 | 中文维基文库官方 MediaWiki API，收录四大名著、章回小说、近现代公版文学与古籍，支持分回目录解析与官方繁简转换 |
| `book/standard-ebooks.js` | Standard Ebooks | 精校英文公版名著库，提供高清封面、主题分类、阅读难度/字数/人气排序筛选与语义化 XHTML 分章在线阅读 |

### 漫画（`comic/`，8 个）

| 文件 | 插件 | 说明 |
| --- | --- | --- |
| `comic/mangadex-en.js` | MangaDex (EN) | MangaDex v5 官方 REST API（英文），支持省流画质开关 |
| `comic/mangadex-zh.js` | MangaDex (中文) | MangaDex v5 官方 REST API（简体/繁體中文），支持省流画质开关 |
| `comic/webtoon-en.js` | WEBTOON (EN) | LINE WEBTOON 英文版 |
| `comic/webtoon-zh-hant.js` | WEBTOON (繁體中文) | LINE WEBTOON 繁體中文版 |
| `comic/xkcd.js` | XKCD | XKCD 官方归档与 JSON API |
| `comic/nhentai.js` | nhentai | nhentai 官方 REST API v2（R18） |
| `comic/h-comic.js` | H-Comic | H-Comic 中文成人漫画（R18） |
| `comic/picacomic.js` | 哔咔漫画 (PicACG) | 哔咔官方 App API（R18，使用原生 `ctx.crypto.hmacSha256` 签名与账号密码契约化登录） |

### 音乐（`music/`，5 个）

| 文件 | 插件 | 说明 |
| --- | --- | --- |
| `music/netease.js` | 网易云音乐 (官方 eapi) | 官方 eapi 接口（使用原生 `ctx.crypto` AES-ECB/MD5，支持扫码 / 短信 / Cookie 登录及音质偏好设置，不播放 30s 试听片段） |
| `music/gdstudio.js` | GDStudio Music API (网易云) | GDStudio 公开聚合音乐接口，支持搜索、封面与双语 LRC 歌词 |
| `music/audius.js` | Audius Public API | Audius 去中心化公开音乐 REST API |
| `music/internet-archive.js` | Internet Archive Audio | Internet Archive 公开音频库 |
| `music/itunes-lrclib.js` | iTunes Search + LRCLIB | Apple iTunes 官方搜索（30s M4A 试听）配合 LRCLIB 同步歌词 |

### 影视（`video/`，7 个）

| 文件 | 插件 | 说明 |
| --- | --- | --- |
| `video/bilibili.js` | 哔哩哔哩 (Bilibili) | 哔哩哔哩官方 Web API，支持 WBI 签名、扫码 / Cookie 登录、发现首页、全站 / 分区 / 番剧影视榜单、筛选搜索、多 P 与合集选集、链接直达及官方 CDN MP4 播放 |
| `video/ikunzy.js` | 爱坤资源 (ikunzy) | AppleCMS v10 节点，支持搜索、分类浏览与 HLS 播放 |
| `video/moduzy.js` | 魔都资源 (moduzy) | AppleCMS v10 节点，支持搜索、分类浏览与 HLS 播放 |
| `video/suoniapi.js` | 索尼资源 (suoniapi) | AppleCMS v10 节点，支持分类浏览与 HLS 播放（上游关闭关键词搜索） |
| `video/apiyhzy.js` | 樱花资源 (apiyhzy) | AppleCMS v10 节点，支持分类浏览与 HLS 播放（上游对搜索返回 403） |
| `video/peertube-framatube.js` | PeerTube (Framatube) | PeerTube v1 REST API，支持分类、搜索与视频播放 |
| `video/internet-archive.js` | Internet Archive Video | Internet Archive 公共领域影视，支持集合浏览、搜索与 MP4 直连 |

## 本地校验与索引构建

新增或修改插件后，请重新生成 `index.min.json` 并通过 TypeScript 与 `xmedia-tool` 做静态校验：

```bash
# 1. 生成包含 SHA-256 摘要的仓库索引 index.min.json
node scripts/build-index.mjs

# 2. 零网络校验所有插件元数据与导出契约
for f in book/*.js comic/*.js music/*.js video/*.js; do
  cargo run --manifest-path /path/to/xmedia/Cargo.toml -p xmedia-tool -- plugin check "$f"
done

# 3. 调试单个插件搜索 / 组件化首页 / 链接解析 / 认证
cargo run --manifest-path /path/to/xmedia/Cargo.toml -p xmedia-tool -- plugin home book/alicesw.js
cargo run --manifest-path /path/to/xmedia/Cargo.toml -p xmedia-tool -- plugin search book/alicesw.js "" --filters '{"category":"17","sort":{"value":"hot","ascending":false}}'
cargo run --manifest-path /path/to/xmedia/Cargo.toml -p xmedia-tool -- plugin resolve-url book/alicesw.js "https://www.alicesw.com/book/53028"
cargo run --manifest-path /path/to/xmedia/Cargo.toml -p xmedia-tool -- plugin auth book/alicesw.js password-captcha --state /tmp/alice-state.json
```
