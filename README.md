# OpenComic Web

轻量自托管漫画书架与纵向阅读器。面向多层文件夹里的散图漫画，保留原始目录结构，支持夜间模式、收藏、续读与双向兼容的同级 `.tbn` 封面。

A lightweight, self-hosted comic shelf and continuous vertical reader for nested libraries of loose images. One Docker container serves the React interface and Fastify API. SQLite stores favorites and reading positions.

## Docker 启动 / Start with Docker

1. 将 `.env.example` 复制为 `.env`。设置 `COMICS_HOST_DIR` 为漫画库的绝对路径，并修改 `AUTH_PASSWORD`。
2. 运行 `docker compose up -d --build`。
3. 打开 `http://localhost:5080`，使用 `AUTH_USER` 和 `AUTH_PASSWORD` 登录。首次启动会在后台扫描。

Copy `.env.example` to `.env`, set an absolute `COMICS_HOST_DIR` and a custom password, then run `docker compose up -d --build`. Open `http://localhost:5080`. The container runs as the `node` user (UID 1000). Give that user read and traverse access to the library and write access to any parent directories where the app should save covers. Use the `opencomic-config` volume to retain settings and reading history across container replacements.

| 环境变量 / Variable | 默认值 / Default | 用途 / Purpose |
| --- | --- | --- |
| `COMICS_HOST_DIR` | — | Compose 主机漫画库路径 / Host library path |
| `COMICS_DIR` | `/comics` in Docker, `./comics` locally | 服务端漫画库路径 / Server library path |
| `CONFIG_DIR` | `/config` in Docker, `./config` locally | SQLite、会话密钥、WebP 缓存，必须在漫画库外 / SQLite, session secret and cache outside the library |
| `PORT` | `5080` | 直启时为监听端口，Compose 中为主机发布端口 / Listener port locally, published port in Compose |
| `AUTH_USER` | `admin` | 单账户用户名 / Single account name |
| `AUTH_PASSWORD` | `opencomic` | 单账户密码。默认值会触发启动警告 / Single account password. The default triggers a startup warning. |
| `SESSION_SECRET` | 自动生成 / Generated | 签名密钥，空值时保存到 `CONFIG_DIR/session.secret` / Signing key persisted when empty |
| `TRUST_PROXY` | `false` | 由可信反代覆盖转发头时设为 `true` / Set to `true` behind a trusted proxy that overwrites forwarded headers |
| `COOKIE_SECURE` | `false` | 强制 HTTPS Cookie。可信代理报告 HTTPS 时会自动启用 / Enforce Secure cookies. Trusted HTTPS forwarding also enables them. |

## 使用 / Usage

- 支持 JPG、JPEG、PNG、WebP、GIF、AVIF 和 BMP。扫描跳过隐藏项、符号链接、非图片文件和没有漫画图像的目录。混合目录可展开子目录，也可点「阅读本目录」阅读直属图片。
- 漫画库顶栏可调整封面尺寸和刷新索引。「继续阅读」与「收藏夹」位于根目录，搜索框即时筛选当前列表。
- 阅读器默认请求原图。「弱网省流」启用后请求最大宽度 1600 px 的 WebP。鼠标滚轮保持连续滚动，左右方向键切换页面。向上滚动或移到窗口顶部可唤出工具栏，底部可跳转到同目录的相邻书籍。
- Open folders via the cover wall and use breadcrumbs to go up. Mixed folders expose their loose images through the **阅读本目录** button. Reader width, theme, lite mode and cover density stay in the current browser. Reading positions and favorites are stored on the server.

## 封面 / Cover sidecars

```text
comics/
└── Series/
    ├── Book 01/
    │   ├── 1.jpg
    │   ├── 2.jpg
    │   └── 10.jpg
    └── Book 01.tbn
```

`Book 01.tbn` 与 `Book 01/` 同级。服务端按图片内容识别已有 JPEG、PNG 或 WebP 侧车。缺少有效封面时，优先使用当前目录的首张漫画页，纯目录则向下寻找首图。阅读器的封面菜单可以把当前页保存为本书或上层目录的 JPEG 侧车。漫画库根本身没有可写侧车。

The reader writes a JPEG sidecar alongside an existing book or ancestor below the library root. It stages the cover as a temporary hidden file in the same directory and atomically replaces the sidecar. Comic pages and directories are never changed by the application. Sidecar naming and JPEG output are compatible with desktop OpenComic's sibling poster convention.

## 本地开发 / Local development

Requires Node.js 22. Point `COMICS_DIR` at a disposable fixture or a comic library, and point `CONFIG_DIR` at a separate writable directory.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run smoke
npm start
```

`npm run smoke` starts the compiled server on a temporary loopback port, serves the compiled SPA, exercises a four-level fixture with real HTTP, and removes that fixture on shutdown.

## 开源许可 / Open source

OpenComic Web 是受桌面版 OpenComic 启发的独立 MIT 项目。上游 OpenComic 以 GPL-3.0 发布。此仓库使用独立编写的 TypeScript、React 和 CSS 实现，并沿用兼容的同级封面文件约定。 [OpenComic 上游 / OpenComic upstream](https://github.com/ollm/OpenComic)
