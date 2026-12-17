<p align="center">
  <img src="./assets/readme/hero-en.svg" width="100%" alt="OpenComic Web turns nested image folders on your NAS into a self-hosted comic shelf across devices">
</p>

[中文](README.md) | **English**

Mount your comic folders in **OpenComic Web**, pick a book on your desktop and keep reading on your phone. Leave the images unpacked and the folders exactly where they are.

## From shelf to page

**Pick up where you left off.** Open a folder and use its resume banner to return to your last page. Each cover shows how far you’ve read.

![Light shelf with a collapsible sidebar, two rows of travel books and a banner to resume Beacon on page 5](./assets/readme/shelf-light.webp)

**See a whole page at once.** On wide screens, pages fit the window height without enlarging small images. Drag the slider in the collapsible thumbnail sidebar or click a page number and type. The settings panel lets you adjust just this book.

![Desktop reader showing the full lighthouse illustration, page 5 selected in the sidebar and reading settings on the right](./assets/readme/reader-scroll.webp)

**Remember the picture but not the page?** By default, folders with at least 300 images and no subfolders open as a thumbnail grid. Pick an image to start reading there.

![Dark gallery with 2,000 images and an option to resume on page 369](./assets/readme/gallery.webp)

These screenshots show the Chinese interface running locally with original illustrations drawn for this demo.

## Start with Docker

The prebuilt image targets `linux/amd64`. Create a deployment directory outside your library. Save a strong password on a single line in `password.txt` and keep the file private. Save the following as `compose.yaml` in the same directory, replacing `/path/to/comics` with the absolute path to your library.

```yaml
services:
  opencomic-web:
    image: ghcr.io/w-kun/opencomic-web:latest
    restart: unless-stopped
    ports:
      - "5080:5080"
    environment:
      AUTH_USER: admin
      AUTH_PASSWORD_FILE: /run/secrets/reader_password
    volumes:
      - /path/to/comics:/comics:ro
      - ./password.txt:/run/secrets/reader_password:ro
      - reader-data:/config
volumes:
  reader-data:
```

```sh
docker compose up -d
```

<details>
<summary>Alternatively, use docker run with the same password file and library path</summary>

```sh
docker run -d --name opencomic-web --restart unless-stopped \
  -p 5080:5080 -e AUTH_USER=admin \
  -e AUTH_PASSWORD_FILE=/run/secrets/reader_password \
  -v /path/to/comics:/comics:ro \
  -v "$PWD/password.txt:/run/secrets/reader_password:ro" \
  -v opencomic-data:/config \
  ghcr.io/w-kun/opencomic-web:latest
```

</details>

Open [http://localhost:5080](http://localhost:5080), replacing `localhost` with your NAS hostname on other devices. Sign in as `admin` with your password. The initial scan runs in the background. Open a book and your position is saved automatically.

- **Account and data.** `AUTH_USER` names the single account. `AUTH_PASSWORD_FILE` takes precedence over `AUTH_PASSWORD`. Keep the volume mounted at `/config` for progress, favorites and preferences. The two examples create different volumes, so reuse your existing one if you switch.
- **Permissions.** The container user (UID 1000) needs read access to the password file and library. Reading and progress tracking work with the read-only mount shown above. To manage covers, remove only the `:ro` after `/comics` and grant write access to the relevant parent folders.
- **Remote access.** Enable `TRUST_PROXY=true` only behind a trusted reverse proxy. Set `COOKIE_SECURE=true` when all access uses HTTPS.

## Make the library yours

### Keep your folders and desktop covers

- Parent folders show total pages and combined progress. Finished books leave the resume list automatically. Turn on “Show completed” to see them again. Show page counts from any depth between 1 and 10, or only on books without subfolders.
- Share covers with desktop OpenComic by keeping `Beacon.tbn` beside `Beacon/`. Right-click a page to set the cover for its book or a parent folder. Right-click a cover to replace or remove it. Within the library, only sidecar covers are written or deleted. Original pages and directories stay untouched.
- Large galleries render only the rows near the viewport. Change or disable the automatic threshold, or right-click a book to choose a view once or save it as the folder default.

### From Windows 11 to your phone

- **Mouse controls.** `Ctrl + wheel` zooms just the page. `Alt + wheel` turns pages. Native middle-click autoscroll stays available. Scroll past the bottom of the last page to open the next book in the folder after one second. Reverse direction to cancel.
- **Screen and color.** Collapse the sidebar and covers resize to fit. Across 4K, 1440p and 1080p displays, iPads and phones, manual sizes are remembered by browser width range. Pair a light shelf with a black reading background and choose blue, green, red or yellow accents.
- **Switch devices.** Progress and preferences follow your account, with overrides for folders and books. Use native fullscreen on supported iPads. If fullscreen is unavailable on iPhone, immersive mode hides the controls. Tap the page to bring them back. Safari’s Add to Home Screen opens the reader in a standalone window without browser toolbars.
- **Save bandwidth.** Read originals or choose HD (up to 2400 px wide) or Lite (1600 px). Both use Lanczos3 resizing. Cached WebP images and gzip for scripts, styles and larger JSON responses reduce downloads.

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>

## License and credits

[MIT License](./LICENSE) · [OpenComic](https://github.com/ollm/OpenComic) inspired the shelf and sidecar convention. [eHunter](https://github.com/hanFengSan/eHunter) inspired the page sizing and spacing controls.
