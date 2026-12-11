<p align="center">
  <img src="./assets/readme/hero-en.svg" width="100%" alt="OpenComic Web — Lightweight self-hosted comic shelf and vertical scroll reader for nested loose-image libraries">
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

<p align="center">
  <a href="https://github.com/w-kun/opencomic-web/actions/workflows/ci-docker.yml"><img src="https://img.shields.io/github/actions/workflow/status/w-kun/opencomic-web/ci-docker.yml?branch=main&style=flat-square&label=CI%20%26%20Docker" alt="CI and Docker build status"></a>
  <a href="https://github.com/w-kun/opencomic-web/pkgs/container/opencomic-web"><img src="https://img.shields.io/badge/ghcr.io-opencomic--web-2C5D92?style=flat-square&logo=docker&logoColor=white" alt="GHCR Docker Image"></a>
  <img src="https://img.shields.io/badge/Node.js-22-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-4B5563?style=flat-square" alt="MIT License"></a>
</p>

---

**OpenComic Web** is a lightweight, single-container self-hosted web comic shelf and continuous vertical scroll reader built for **deeply nested libraries of loose images**.

No repacking into `.cbz` archives and no flattening carefully organized artist/category trees into two fixed levels. Mount your existing library to browse a crisp OpenComic-inspired cover wall, read and write desktop-compatible `.tbn` sidecar covers, and read smoothly over high-latency or remote connections with cached WebP thumbnails and on-demand lite mode.

## Preview

### Default Light Cover Wall (OpenComic White Aesthetic)

<p align="center">
  <img src="./assets/readme/shelf-light.png" width="100%" alt="OpenComic Web default light cover wall displaying nested artist folders, .tbn covers, favorites, and topbar night mode toggle">
</p>

### Night Mode · Mixed Folders & Live Grid-Size Slider

<p align="center">
  <img src="./assets/readme/shelf-dark.png" width="100%" alt="OpenComic Web night mode inside a mixed folder showing both child folders and loose cover images alongside the continuous grid size slider">
</p>

### Continuous Vertical Reader · Right-Click `.tbn` Cover Menu

<p align="center">
  <img src="./assets/readme/reader-scroll.png" width="100%" alt="OpenComic Web vertical scroll reader with configurable 30px page gap, reader settings, and right-click context menu to save .tbn covers">
</p>

## Key Features

| Feature | Details |
| :--- | :--- |
| **Preserves arbitrary folder trees** | Browses nested hierarchies (`Artist → Category → Subgroup → Book`) without flattening; automatically skips hidden files, `.txt`, and non-image media folders |
| **First-class mixed folders** | When a folder holds both subdirectories and loose cover images, loose images render right on the cover wall as 420 px WebP cards (left-click to jump to page, right-click to set cover) |
| **Bidirectional `.tbn` sidecars** | Reads sibling `<name>.tbn` files by magic bytes (JPEG / PNG / WebP) and writes OpenComic-compatible JPEG sidecars for the current book or any ancestor directory |
| **Strict write boundary** | Only atomic `.tbn` writes inside the library root are permitted; path traversal and symlink escapes are rejected, and comic pages/directories are never modified |
| **Light default & Night Mode** | Crisp OpenComic white theme by default with a topbar Night Mode toggle and a live `100–360 px` grid-size slider with one-click reset |
| **Vertical scroll reader** | Fine-grained page scale (`40%`–`100%`, fit, original, `20%–200%` custom), configurable page gap (default `30 px`, `0 px` seamless to `300 px` custom), auto-saved reading positions, and prev/next book navigation |
| **Remote & weak-network friendly** | Server-side `libvips (sharp)` WebP thumbnail cache; original pages by default with a one-click Lite Mode (`1600 px` WebP) and 4-page lookahead preloading |
| **Single-account auth** | Signed 30-day `HttpOnly` cookie session and login rate limiting protecting every API, thumbnail, and page route |

## Quick Start (Docker Compose)

Pull the prebuilt `linux/amd64` image directly from GitHub Container Registry:

```yaml
services:
  opencomic-web:
    image: ghcr.io/w-kun/opencomic-web:latest
    container_name: opencomic-web
    init: true
    ports:
      - "5080:5080"
    environment:
      TZ: UTC
      PORT: "5080"
      COMICS_DIR: /comics
      CONFIG_DIR: /config
      AUTH_USER: admin
      # Set a strong password; escape literal $ as $$ in Docker Compose YAML
      AUTH_PASSWORD: "change-this-password"
      TRUST_PROXY: "false"   # Set to "true" behind a trusted reverse proxy
      COOKIE_SECURE: "false" # Set to "true" when served strictly over HTTPS
    volumes:
      - /path/to/your/comics:/comics
      - ./config:/config
    restart: unless-stopped
```

Start the container:

```sh
docker compose up -d
```

Open `http://localhost:5080` and sign in. The initial library scan runs automatically in the background.

> **Permissions note**: The container runs as `node` (UID 1000) by default. Grant UID 1000 read/traverse access to `/comics` (and write access where you want `.tbn` covers saved), or set `user:` in Compose to match your NAS directory owner.

<details>
<summary>Build from source & full environment variable reference</summary>

Copy `.env.example` to `.env`, set `COMICS_HOST_DIR` and `AUTH_PASSWORD`, then run `docker compose up -d --build`.

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `COMICS_HOST_DIR` | — | Host comic library path used by the bundled `docker-compose.yml` |
| `COMICS_DIR` | `/comics` (`./comics` locally) | Library root inside the server |
| `CONFIG_DIR` | `/config` (`./config` locally) | SQLite database, session secret, and WebP cache (must stay outside `COMICS_DIR`) |
| `PORT` | `5080` | Listening port |
| `AUTH_USER` | `admin` | Single-account username |
| `AUTH_PASSWORD` | `opencomic` | Single-account password (default logs a startup warning) |
| `AUTH_PASSWORD_FILE` | — | Optional container path to a plain-text password file (overrides `AUTH_PASSWORD`) |
| `SESSION_SECRET` | Auto-generated | Cookie signing secret; generated and stored in `CONFIG_DIR/session.secret` when empty |
| `TRUST_PROXY` | `false` | Trust `X-Forwarded-*` headers from a reverse proxy |
| `COOKIE_SECURE` | `false` | Force `Secure` cookies for HTTPS deployments |

</details>

## `.tbn` Cover Sidecar Convention

```text
comics/
└── Series/
    ├── Book 01/
    │   ├── 1.jpg
    │   ├── 2.jpg
    │   └── 10.jpg
    └── Book 01.tbn   # Sibling cover recognized by both OpenComic Web and desktop OpenComic
```

- **Lookup order**: Sibling `.tbn` sidecar (format detected by magic bytes: JPEG / PNG / WebP) → first loose page in directory → recursive first image inside subfolders.
- **Writing covers**: Right-click any page in the reader or any loose-image card on the shelf (`Shift + Right-Click` keeps the native browser menu) to save a JPEG `.tbn` sidecar for the current folder or any ancestor below the library root via atomic temp-file replacement.
- **Supported formats**: JPG, JPEG, PNG, WebP, GIF, AVIF, and BMP (natural numeric sorting).

## Local Development

Requires Node.js 22:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run smoke
npm start
```

`npm run smoke` launches the production bundle on an ephemeral loopback port, runs end-to-end HTTP checks against a four-level temporary fixture, and removes the fixture on shutdown.

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>

## License & Acknowledgements

- Licensed under the [MIT License](./LICENSE). All backend, frontend, and styling code is written independently in TypeScript, React, and CSS.
- Visual aesthetic and sibling `.tbn` cover convention are inspired by [OpenComic](https://github.com/ollm/OpenComic) (GPL-3.0).
- Fine-grained vertical reader scaling and page gap controls are inspired by [eHunter](https://github.com/hanFengSan/eHunter).
