# xmedia-sources

xmedia 的外部数据源仓库：按漫画、音乐、视频三个领域分目录，以 JSON 文件维护各类内容源，供 xmedia 手动导入。主程序不再内置默认源，启动时也不自动导入，全部按需导入；重复导入同一 `sourceUrl` 会按源覆盖更新。

## 源清单

### 漫画（`comic/`，8 条）

| 文件 | 源 |
| --- | --- |
| `comic/public.json` | MangaDex (EN)、MangaDex (中文)、WEBTOON (EN)、WEBTOON (繁體中文)、XKCD |
| `comic/nhentai.json` | nhentai（R18） |
| `comic/h-comic.json` | H-Comic（R18） |
| `comic/picacomic.json` | 哔咔漫画（R18，需登录） |

### 音乐（`music/`，5 条）

| 文件 | 源 |
| --- | --- |
| `music/public.json` | GDStudio（网易云）、Audius、Internet Archive Audio、iTunes Search + LRCLIB |
| `music/netease.json` | 网易云音乐（官方 eapi，扫码/短信登录；登录后按账号权限播放，无权限时不播放试听片段） |

### 影视（`video/`，6 条）

| 文件 | 源 |
| --- | --- |
| `video/public.json` | 爱坤、魔都、索尼、樱花（均为 AppleCMS 接口）、PeerTube (Framatube)、Internet Archive Video |
