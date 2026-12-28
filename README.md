# 华语拾光 · 近 20 年华语乐坛 Top (iOS PWA)

一款专为 iPhone 打造的仿原生 Apple Music 体验音乐应用（PWA），精选 **2006–2026 近 20 年华语乐坛 Top 80 金曲**，支持深度对接你的 **Navidrome / Subsonic (OpenSubsonic) / Jellyfin** 私有音乐服务器，同时提供本机离线缓存与本地音频导入。

## 核心亮点

- **iPhone 原生级 PWA 体验**：全屏无地址栏、安全区适配、专辑主色流体背景、锁屏与 AirPods Media Session 切歌、手势滑动切歌/下滑收起。
- **2006–2026 华语 Top 80 编年曲库**：覆盖近 20 年每一年份的时代代表金曲，提供年代/曲风筛选、年份时光机、代表歌手合集、8 大专题歌单及 Apple 官方高清封面与 30 秒试听。
- **深度对接私有音乐服务器**：
  - 完整支持 **Navidrome / Subsonic (OpenSubsonic)**（MD5 加盐 Token 认证、歌单、搜歌、OpenSubsonic 滚动歌词、Scrobble、按需转码限流）。
  - 完整支持 **Jellyfin**（账号登录自动换取 Token 或直接填 API Key、歌单、原生歌词、5G 码率控制）。
  - **简繁智能曲库匹配**：自动将你的私有曲库歌曲匹配至华语 Top 80 榜单，点亮无损/完整版流式播放。
- **离线缓存与本地导入**：支持把私有服务器歌曲一键缓存至手机 IndexedDB 离线收听，也支持从 iPhone「文件」App 直接导入 MP3/M4A/FLAC/WAV。

## 快速开始（局域网用 iPhone 立即体验）

```powershell
npm install
npm run dev
```

终端会输出局域网地址（例如 `http://192.168.x.x:5173`）。确保 iPhone 与电脑连接同一 Wi-Fi，用 Safari 打开该地址：
1. 点击底部 **分享** 按钮
2. 选择 **添加到主屏幕**
3. 从桌面图标启动即可全屏运行！

## 出门 5G 听歌：免费公网部署

项目已自带 Vercel（`vercel.json` + `api/proxy.ts`）和 Cloudflare Pages（`functions/api/proxy.ts`）的跨域流媒体代理配置：

### 方式一：Vercel 一键部署
1. 将本项目推送至 GitHub 仓库。
2. 登录 [Vercel](https://vercel.com) → Import Repository → 直接点击 Deploy（`vercel.json` 已自动配置构建命令与 `dist` 输出目录）。
3. 部署完成后获得 `https://xxx.vercel.app` 地址，在 iPhone Safari 打开并「添加到主屏幕」。
4. 进入 App 的 **服务** 页填写你的私有音乐服务器地址；如遇浏览器跨域（CORS）拦截，打开「启用内置跨域代理」开关即可。

### 方式二：Cloudflare Pages 部署
1. 登录 Cloudflare Dashboard → Workers & Pages → Create → Pages → 连接 Git 仓库。
2. 构建命令填 `npm run build`，输出目录填 `dist`。
3. Cloudflare 会自动托管 `functions/api/proxy.ts` 作为 `/api/proxy` 代理接口。

## 常用脚本

- `npm run dev` — 启动开发服务器（已开启 `--host` 供局域网手机访问）
- `npm run build` — 生成生产包到 `dist/`
- `npm run test` — 运行核心算法单元测试（MD5、简繁曲库匹配、LRC 歌词解析、协议构造）
