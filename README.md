<p align="center">
  <img src="./assets/readme/hero-zh.svg" width="100%" alt="OpenComic Web 自托管漫画书架，把 NAS 上的多级图片目录变成跨设备同步的封面墙">
</p>

**中文** | [English](README.en.md)

把 NAS 上的漫画目录挂到 **OpenComic Web**，就能在电脑上选书、在手机上接着读，散图不用打包，文件夹也不用重排。

## 从书架读到单页

**回到上次那本书。** 展开左侧导航，在任意子目录点「继续阅读」，就能回到上次停下的那一页。封面底边显示每本书读了多少。

![浅色书架显示两行旅行画册、目录面包屑和《灯塔来信》第 5 页的续读横幅](./assets/readme/shelf-light.webp)

**整页看，随时跳。** 宽屏默认适应屏高，小图保留原尺寸。左侧缩略图栏可折叠，拖动栏底的进度条或点击页码输入数字即可跳页。右上角的设置可以只对当前作品生效。

![桌面阅读器完整显示灯塔插画，左侧选中第 5 页，右侧展开阅读设置](./assets/readme/reader-scroll.webp)

**记得画面，忘了页码？** 纯图片目录达到 300 张时，默认先打开缩略图网格。点中那张图，就从该页开始读。

![夜间模式下的 2000 张图片合集，可从网格选图或从第 369 页继续阅读](./assets/readme/gallery.webp)

以上截图来自本地运行的中文版界面，使用专为演示绘制的原创画册。

## 用 Docker 启动

预构建镜像适用于 `linux/amd64`。在漫画库之外新建一个部署目录，在其中创建 `password.txt`，第一行只写你的强密码，妥善保管这个文件。将以下内容保存为同目录下的 `compose.yaml`，把 `/path/to/comics` 换成漫画库的绝对路径。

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
<summary>也可以使用 docker run（同样需要先准备密码文件并替换路径）</summary>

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

打开 [http://localhost:5080](http://localhost:5080)（在其他设备上把 `localhost` 换成 NAS 主机名），用 `admin` 和设置的密码登录。首次扫描在后台进行，点开一本书后，阅读位置会自动保存。

- **账号与数据**　`AUTH_USER` 设置单个登录账号，`AUTH_PASSWORD_FILE` 优先于 `AUTH_PASSWORD`。保留挂到 `/config` 的数据卷，进度、收藏和偏好都在里面。两种启动方式使用不同的卷，切换时请复用原卷。
- **目录权限**　容器默认用户（UID 1000）需要能读取密码文件和漫画库。示例只读挂载漫画库，可正常阅读和保存进度。要在网页上管理封面，仅去掉 `/comics` 后的 `:ro`，并授予相应父目录写权限。
- **远程访问**　通过可信的 HTTPS 反向代理访问时，可启用 `TRUST_PROXY=true`。全程使用 HTTPS 时再设 `COOKIE_SECURE=true`。

## 按自己的习惯阅读

### 保留目录和桌面版封面

- 多级目录逐层汇总总页数和阅读进度。读完的作品自动退出续读列表，打开「显示已读完」即可找回。封面页数可从第 1–10 层中的任一层起显示，也可以只显示在最终单本上。
- 与桌面版 OpenComic 共用同级同名的 `.tbn` 封面，例如 `灯塔来信/` 旁的 `灯塔来信.tbn`。右键图片可为本书或上级目录设海报，右键封面可更换或删除海报。库内写入和删除仅限侧车封面，原图和漫画目录不会被改写或删除。
- 大合集网格只渲染视口附近的缩略图。可更改或关闭自动切换阈值，也可右键单本，临时选择打开方式或为该目录记住默认方式。

### 从 Windows 11 桌面到手机

- **鼠标阅读**　`Ctrl + 滚轮` 只缩放漫画，`Alt + 滚轮` 逐页翻动，保留浏览器原生中键自动滚屏。到末页底部再向下滚，1 秒后进入同目录下一本，反向滚动即可取消。
- **屏幕与配色**　左栏可折叠，封面随可用宽度自动调整。4K、2K、1080p 显示器、iPad 和手机按浏览器窗口宽度分档，手动尺寸分档记忆。浅色书架可搭配纯黑阅读背景，另有蓝、绿、红、黄四种强调色。
- **换设备续读**　同一账号共享进度和偏好，目录和单本可单独设置。支持系统全屏的 iPad 可直接全屏。iPhone 浏览器无法全屏时自动进入沉浸阅读，轻触画面呼出顶栏退出。在 Safari 中「添加到主屏幕」后可从图标独立打开，隐藏浏览器工具栏。
- **省流阅读**　可选原图、高清适屏（最大宽度 2400 px）或弱网省流（1600 px）。两档缩图使用 Lanczos3，配合 WebP 缓存和网页资源、较大 JSON 响应的 gzip 压缩，减少传输量。

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>

## 许可与致谢

[MIT 许可证](./LICENSE) · 书架和侧车封面约定借鉴 [OpenComic](https://github.com/ollm/OpenComic)，阅读比例与页间隔设置参考 [eHunter](https://github.com/hanFengSan/eHunter)。
