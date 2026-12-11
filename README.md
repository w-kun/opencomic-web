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
| `AUTH_PASSWORD_FILE` | — | 容器内的密码文件路径，优先于 `AUTH_PASSWORD` / Container path to a password file that takes precedence over `AUTH_PASSWORD` |
| `SESSION_SECRET` | 自动生成 / Generated | 签名密钥，空值时保存到 `CONFIG_DIR/session.secret` / Signing key persisted when empty |
| `TRUST_PROXY` | `false` | 由可信反代覆盖转发头时设为 `true` / Set to `true` behind a trusted proxy that overwrites forwarded headers |
| `COOKIE_SECURE` | `false` | 强制 HTTPS Cookie。可信代理报告 HTTPS 时会自动启用 / Enforce Secure cookies. Trusted HTTPS forwarding also enables them. |

### 密码含特殊字符 / Passwords with special characters

支持 `!@#$%^&*` 等特殊字符。在 `docker-compose.yml` 中直接写密码时，用引号包住含 `#!@%&*` 等字符的 YAML 值，并将每个字面 `$` 写成 `$$`，避免 Compose 插值。在 `.env` 中直接写密码时可使用单引号保留字面值。

也可以把只含密码的文件放到容器可读取的位置，然后在 `.env` 中设置 `AUTH_PASSWORD_FILE=/config/auth.password`。例如，可将文件放入 `opencomic-config` 卷。服务只去掉文件末尾的 CR 和 LF，保留空格与特殊字符。密码文件应只允许部署者和容器用户读取。

Special characters such as `!@#$%^&*` are supported. Quote YAML values containing punctuation and use `$$` for a literal dollar sign in the Compose YAML. To bypass YAML escaping and Compose interpolation for the password itself, put it in a file readable inside the container and set `AUTH_PASSWORD_FILE=/config/auth.password`. Only final CR and LF characters are removed.

## 使用 / Usage

- 支持 JPG、JPEG、PNG、WebP、GIF、AVIF 和 BMP。扫描跳过隐藏项、符号链接、非图片文件和没有漫画图像的目录。混合目录可展开子目录，也可点「阅读本目录」阅读直属图片。
- 漫画库顶栏的「网格视图」可以把封面尺寸调到 100–360 px，默认 180 px。「继续阅读」与「收藏夹」位于根目录，搜索框也会筛选混合目录内的散图卡片。
- 阅读器默认请求原图。「弱网省流」启用后请求最大宽度 1600 px 的 WebP。鼠标滚轮保持连续滚动，左右方向键切换页面。向上滚动或移到窗口顶部可唤出工具栏，底部可跳转到同目录的相邻书籍。
- Open folders via the cover wall and use breadcrumbs to go up. In mixed folders, use a loose-image card to open its page or **阅读本目录** to open the folder as a book. Reader scale, page gap, theme, lite mode and grid size stay in the current browser. Reading positions and favorites are stored on the server.

混合目录中的散图卡片可直接打开到对应页。右键点击散图或阅读器内的图片，可设为本目录或上层目录的封面、下载原图，或复制到剪贴板。按住 Shift 右键可使用浏览器菜单。复制图片需要浏览器支持并允许剪贴板访问。阅读设置里可以调整比例和页间隔。默认页间隔为 30 px，选择 0 px 可连续显示长图。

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
