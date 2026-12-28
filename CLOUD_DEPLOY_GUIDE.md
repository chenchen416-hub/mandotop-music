# 不开电脑 24 小时听歌：GitHub Pages + Cloudflare R2 上线指南

本方案完全免费（GitHub Pages 免费托管 App 页面 + Cloudflare R2 免费 10GB 存储且**无限免流量费**），配置完后**彻底不用开电脑**，iPhone 用 Wi-Fi 或 5G 随时打开桌面 App 就能听全部 122 首高清歌曲（带锁屏封面与同步滚动歌词）。

> 安全说明：`.gitignore` 已自动排除 `music/`、`cloud-bundle/` 和 `.env.cloud`，推送到 GitHub 的仓库**只包含约 400KB 的纯前端代码**，不会上传任何音频文件或密钥。

---

## 第 1 步：把 App 页面免费发布到 GitHub Pages（约 2 分钟）

1. 登录你的 [GitHub](https://github.com) → 点击右上角 `+` → **New repository**，新建仓库（例如命名为 `mandotop-music`，Public 公开仓库可免费使用 GitHub Pages）。
2. 在本机 PowerShell 执行（把 `<你的GitHub用户名>` 换成你自己的用户名）：
   ```powershell
   cd C:\Users\admin\.gemini\antigravity\scratch\mandotop-music
   git init -b main
   git add .
   git commit -m "Deploy MandoTop Music PWA"
   git remote add origin https://github.com/<你的GitHub用户名>/mandotop-music.git
   git push -u origin main
   ```
3. 打开该 GitHub 仓库网页 → **Settings** → 左侧 **Pages** → **Source** 选择 **GitHub Actions**。
4. 切到仓库顶部的 **Actions** 标签，等待约 30 秒绿勾完成后，你会得到永久 HTTPS 网址：
   ```
   https://<你的GitHub用户名>.github.io/mandotop-music/
   ```

---

## 第 2 步：把 `cloud-bundle/` 上传到 Cloudflare R2（免费 10GB + 0 流量费，约 3 分钟）

电脑已经为你把 122 首歌曲打包到了 `cloud-bundle/`（192k 高清 AAC `.m4a` + `faststart` 秒开优化，约 737 MB，含 122 张封面、122 份同步歌词与 `library.json`）。

1. 注册/登录 [Cloudflare 控制台](https://dash.cloudflare.com) → 左侧菜单 **R2 Object Storage** → **Create bucket**（例如命名为 `mandotop-music`）。
2. 打开该 Bucket → **Settings**：
   - 找到 **Public Development URL**（或绑定自定义域名）→ 点击 **Enable**，记住生成的公网地址，例如 `https://pub-xxxxxxxx.r2.dev`。
   - 找到 **CORS Policy** → 点击 **Edit**，直接把本机 `cloud-bundle/r2-cors.json` 的内容粘贴进去并保存。
3. 回到 R2 首页 → 右侧 **Manage R2 API Tokens** → **Create API Token** → 权限选 **Object Read & Write**，复制生成的：
   - **S3 API Endpoint**（形如 `https://<账户ID>.r2.cloudflarestorage.com`）
   - **Access Key ID**
   - **Secret Access Key**
4. 在项目根目录新建 `.env.cloud` 文件（仅存本机，不会提交到 GitHub）：
   ```ini
   S3_ENDPOINT=https://<你的账户ID>.r2.cloudflarestorage.com
   S3_BUCKET=mandotop-music
   S3_ACCESS_KEY_ID=<你的AccessKeyID>
   S3_SECRET_ACCESS_KEY=<你的SecretAccessKey>
   S3_REGION=auto
   CLOUD_PUBLIC_URL=https://pub-xxxxxxxx.r2.dev
   ```
5. 运行一键上传命令（支持断点续传，后续加新歌也只需跑这两条）：
   ```powershell
   cd C:\Users\admin\.gemini\antigravity\scratch\mandotop-music
   npm run upload-cloud
   ```

> 备选：如果你之后使用**阿里云 OSS** 或 **腾讯云 COS**，同样兼容上述 S3 上传脚本（只需把 `S3_ENDPOINT` 和 `S3_REGION` 换成对应区域，并在控制台开启公共读与 GET/HEAD 跨域即可）。

---

## 第 3 步：iPhone 绑定一次，从此永远不用开电脑！

1. 在 iPhone **Safari** 打开你的 GitHub Pages 网址（可以直接拼上云曲库参数实现自动绑定）：
   ```
   https://<你的GitHub用户名>.github.io/mandotop-music/?cloud=https://pub-xxxxxxxx.r2.dev
   ```
   （也可以打开普通网址后，在底部 **服务** 页填入 `https://pub-xxxxxxxx.r2.dev` 并点「连接并同步云端曲库」。）
2. 点击 Safari 底部 **分享** → **添加到主屏幕**，替换掉之前指向 `http://172.20.10.3:5173` 的旧桌面图标。
3. **可选进阶**：在 GitHub 仓库 → **Settings → Secrets and variables → Actions → Variables** 新增变量 `CLOUD_LIBRARY_URL` = `https://pub-xxxxxxxx.r2.dev`，以后每次重新构建都会默认内置你的云曲库地址，换手机也免填！

---

## 以后想往云端加新歌怎么办？

1. 把新歌（MP3/FLAC/WAV 及可选 `.lrc`）放进 `music/` 文件夹。
2. 运行两条命令（自动增量转码 + 自动增量上传，几秒钟搞定）：
   ```powershell
   npm run export-cloud
   npm run upload-cloud
   ```
3. 手机上打开 App 点一下「刷新」，新歌立刻上线！
