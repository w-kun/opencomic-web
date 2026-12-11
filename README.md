<p align="center">
  <img src="./assets/readme/hero-zh.svg" width="100%" alt="OpenComic Web — 面向多层散图漫画库的轻量自托管 Web 书架与纵向阅读器">
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/w-kun/opencomic-web/actions/workflows/ci-docker.yml"><img src="https://img.shields.io/github/actions/workflow/status/w-kun/opencomic-web/ci-docker.yml?branch=main&style=flat-square&label=CI%20%26%20Docker" alt="CI and Docker build status"></a>
  <a href="https://github.com/w-kun/opencomic-web/pkgs/container/opencomic-web"><img src="https://img.shields.io/badge/ghcr.io-opencomic--web-2C5D92?style=flat-square&logo=docker&logoColor=white" alt="GHCR Docker Image"></a>
  <img src="https://img.shields.io/badge/Node.js-22-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-4B5563?style=flat-square" alt="MIT License"></a>
</p>

---

**OpenComic Web** 是一款轻量、单容器部署的自托管 Web 漫画书架与纵向卷轴阅读器，专为**多层嵌套的散图漫画库**打造。

无需打包成 `.cbz`，也不用像传统媒体库那样把精心整理的画师与分类目录拍平为两层——直接挂载原目录即可在浏览器中享受接近桌面版 OpenComic 的清爽封面墙、双向兼容的 `.tbn` 侧车封面，以及针对远程/弱网环境优化的 WebP 缩略图与一键省流阅读。

## 界面预览

### 浅色默认封面墙（OpenComic 白色风格）

<p align="center">
  <img src="./assets/readme/shelf-light.png" width="100%" alt="OpenComic Web 默认白色封面墙：展示多级画师目录、.tbn 封面、收藏状态与顶栏夜间模式开关">
</p>

### 夜间模式 · 混合目录与「网格大小」实时滑块

<p align="center">
  <img src="./assets/readme/shelf-dark.png" width="100%" alt="OpenComic Web 夜间模式：在混合目录中同时展示子目录与直属散图封面卡片，顶栏打开连续网格大小滑块">
</p>

### 连续纵向阅读器 · 右键直设 `.tbn` 封面

<p align="center">
  <img src="./assets/readme/reader-scroll.png" width="100%" alt="OpenComic Web 连续纵向卷轴阅读器：展示 30px 页间隔、顶栏阅读设置以及右键将图片设为本书或上级文件夹海报的菜单">
</p>

## 核心特性

| 能力 | 说明 |
| :--- | :--- |
| **原样保留任意层级目录** | 完整映射 `画师 → 分类 → 子分组 → 单本散图` 等多层结构，面包屑逐级返回；自动忽略隐藏文件、`.txt` 及不含图片的纯音视频目录 |
| **混合目录直属散图上墙** | 子目录与直属图片（如杂志封面）并存时，散图以 420 px WebP 卡片直接展示，左键直达对应页，右键即可设为封面 |
| **双向兼容 `.tbn` 侧车封面** | 优先按真实文件魔数读取同级 `.tbn`（支持 JPEG / PNG / WebP）；阅读器或封面墙右键可一键写入本书或任意上级目录的 `.tbn`，与桌面版 OpenComic 互通 |
| **严格写入边界** | 仅允许在漫画库内原子写入合法目标的 `.tbn` 侧车文件，拒绝路径穿越与符号链接逃逸，绝不修改或删除任何漫画原图与目录 |
| **高颜值双主题与自由缩放** | 默认 OpenComic 白色风格，顶栏一键切换夜间模式；书架提供 `100–360 px` 连续网格滑块与一键复位 |
| **精致纵向卷轴阅读** | 借鉴 eHunter 交互：细分页面比例（`40%`–`100%` / 适应屏宽 / 原宽 / `20%–200%` 自定义）、可调页间隔（默认 `30 px`，支持 `0 px` 无缝与 `0–300 px` 自定义）、自动续读与同目录上下本跳转 |
| **远程与弱网加速** | 服务端基于 `libvips (sharp)` 生成并持久化缓存 WebP 缩略图；正文默认原图，支持一键切换「弱网省流」（1600 px WebP）与后四页预加载 |
| **单账号安全鉴权** | 单账号登录 + 30 天签名 `HttpOnly` Cookie + 登录限速，保护全部 API 与图片路由，适合内网穿透与反代部署 |

## 快速部署（Docker Compose）

直接使用 GitHub Container Registry 预构建镜像（`linux/amd64`），无需本地编译：

```yaml
services:
  opencomic-web:
    image: ghcr.io/w-kun/opencomic-web:latest
    container_name: opencomic-web
    init: true
    ports:
      - "5080:5080"
    environment:
      TZ: Asia/Shanghai
      PORT: "5080"
      COMICS_DIR: /comics
      CONFIG_DIR: /config
      AUTH_USER: admin
      # 请修改为你的登录密码；若密码包含 $，在 Docker Compose 中需写成 $$ 以避免变量插值
      AUTH_PASSWORD: "change-this-password"
      TRUST_PROXY: "false"   # 置于反代/内网穿透后可改为 "true"
      COOKIE_SECURE: "false" # 全程 HTTPS 访问可改为 "true"
    volumes:
      - /path/to/your/comics:/comics
      - ./config:/config
    restart: unless-stopped
```

启动服务：

```sh
docker compose up -d
```

打开 `http://localhost:5080` 登录即可使用，首次启动会在后台增量扫描漫画库。

> **权限提示**：容器默认以 `node`（UID 1000）运行。若宿主机漫画目录归属 `root` 且希望通过网页写回 `.tbn` 封面，请在 `docker-compose.yml` 中按需指定对应的 `user:`（例如 NAS 常见为 `user: "0:0"`）。

<details>
<summary>从源码自行构建与全部环境变量说明</summary>

复制 `.env.example` 为 `.env`，设置 `COMICS_HOST_DIR` 与 `AUTH_PASSWORD` 后运行 `docker compose up -d --build`。

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `COMICS_HOST_DIR` | — | 仓库自带 `docker-compose.yml` 中的宿主机漫画库路径 |
| `COMICS_DIR` | `/comics`（本地 `./comics`） | 容器内漫画库根目录 |
| `CONFIG_DIR` | `/config`（本地 `./config`） | SQLite 数据库、会话密钥与 WebP 缓存目录（必须位于漫画库之外） |
| `PORT` | `5080` | 服务监听端口 |
| `AUTH_USER` | `admin` | 单账号登录用户名 |
| `AUTH_PASSWORD` | `opencomic` | 单账号登录密码（使用默认值会在启动日志中警告） |
| `AUTH_PASSWORD_FILE` | — | 可选，容器内纯文本密码文件路径，优先于 `AUTH_PASSWORD` |
| `SESSION_SECRET` | 自动生成 | Cookie 签名密钥；留空时自动生成并持久化至 `CONFIG_DIR/session.secret` |
| `TRUST_PROXY` | `false` | 处于可信反代之后时设为 `true`，正确识别转发协议 |
| `COOKIE_SECURE` | `false` | 强制启用 HTTPS `Secure` Cookie |

</details>

## `.tbn` 侧车封面规范

```text
comics/
└── Series/
    ├── Book 01/
    │   ├── 1.jpg
    │   ├── 2.jpg
    │   └── 10.jpg
    └── Book 01.tbn   # 与对应目录同级、同名，桌面版 OpenComic 同步识别
```

- **读取顺序**：同级 `.tbn` 侧车（按图像字节自动识别 JPEG / PNG / WebP）→ 当前目录首张漫画页 → 子目录递归首图。
- **写入方式**：在阅读器或混合目录散图卡片上**右键点击**（按住 `Shift + 右键` 保留浏览器原生菜单），选择「将图片设置为海报」或「将图片设置为另一个文件夹的海报」，服务端将以隐藏临时文件落盘并原子替换目标 `.tbn`，同时刷新 WebP 缩略图缓存。
- **支持格式**：JPG、JPEG、PNG、WebP、GIF、AVIF、BMP（自然数字排序）。

## 本地开发

需要 Node.js 22：

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run smoke
npm start
```

`npm run smoke` 会在本地回环端口拉起生产构建，针对四层嵌套临时夹具执行完整 HTTP 冒烟验证并在退出时自动清理。

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>

## 开源许可与致谢

- 本项目以 [MIT License](./LICENSE) 发布，全部前后端代码均为原创 TypeScript、React 与 CSS 实现。
- 设计语言与 `.tbn` 侧车封面约定致敬桌面端开源项目 [OpenComic](https://github.com/ollm/OpenComic)（GPL-3.0）。
- 纵向阅读器的细分比例与页间隔体验借鉴了 [eHunter](https://github.com/hanFengSan/eHunter) 的优秀思路。
