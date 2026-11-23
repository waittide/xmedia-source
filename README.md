# xmedia-sources

xmedia 的外部数据源仓库，与主程序源码分开独立管理，**不作为内置源**，不会被 xmedia 启动时自动导入。

## 导入方式

在 xmedia 中进入对应领域 →「设置」→「来源」→ 鼠标移到「导入」→「导入 JSON」，选择本仓库中的 JSON 文件即可。重复导入同一个源会按 `sourceUrl` 覆盖更新。

## 目录

| 文件 | 领域 | 说明 |
| --- | --- | --- |
| `comic/nhentai.json` | 漫画 | nhentai 官方 REST API v2，无需登录；匿名访问有速率限制 |
| `comic/h-comic.json` | 漫画 | H-Comic 中文成人漫画，解析 SvelteKit `__data.json` |
| `comic/picacomic.json` | 漫画 | 哔咔漫画 App API（HMAC-SHA256 签名），**需要登录** |

以上均为 R18 内容，`sourceGroup` 统一带 `R18` 标记。

## 内容过滤

所有源都会在请求和结果两层自动排除涉及未成年人的内容：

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
