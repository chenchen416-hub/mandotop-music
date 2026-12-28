import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  FileJson,
  Globe,
  Loader2,
  Server,
  ShieldAlert,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type {
  CloudLibraryConfig,
  MaxBitRate,
  ServerConfig,
  ServerType,
} from '../types/music';
import { useMusic } from '../context/MusicContext';
import { formatBytes } from '../services/offlineStore';

export const ServerSettingsView: React.FC = () => {
  const {
    serverConfig,
    serverStatus,
    connectServer,
    disconnectServer,
    cloudConfig,
    cloudStatus,
    cloudTracks,
    connectCloudLibrary,
    disconnectCloudLibrary,
    offlineItems,
    clearOfflineCache,
    showToast,
    fullOnlyMode,
    setFullOnlyMode,
    pcMusicDir,
    pcTracks,
    refreshPcLibrary,
    networkInterfaces,
    importListen1Json,
  } = useMusic();

  const [form, setForm] = useState<ServerConfig>(serverConfig);
  const [cloudForm, setCloudForm] = useState<CloudLibraryConfig>(cloudConfig);
  const [testing, setTesting] = useState(false);
  const [testingCloud, setTestingCloud] = useState(false);
  const [scanningPc, setScanningPc] = useState(false);
  const listen1InputRef = useRef<HTMLInputElement | null>(null);

  const handleConnectCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingCloud(true);
    try {
      await connectCloudLibrary(cloudForm);
    } catch {
      // Error displayed cleanly in cloudStatus card
    } finally {
      setTestingCloud(false);
    }
  };

  const handleCopyMagicLink = async () => {
    if (!cloudForm.baseUrl.trim() || typeof window === 'undefined') return;
    try {
      const target = new URL(window.location.href);
      target.searchParams.set('cloud', cloudForm.baseUrl.trim());
      if (cloudForm.accessToken?.trim()) {
        target.searchParams.set('token', cloudForm.accessToken.trim());
      } else {
        target.searchParams.delete('token');
      }
      await navigator.clipboard.writeText(target.toString());
      showToast('已复制一键绑定链接，在手机 Safari 打开即可自动同步云曲库');
    } catch {
      showToast('复制失败，请手动复制网址');
    }
  };

  const totalOfflineBytes = offlineItems.reduce((sum, i) => sum + (i.size || 0), 0);

  const updateField = <K extends keyof ServerConfig>(
    key: K,
    val: ServerConfig[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    try {
      await connectServer(form);
    } catch {
      // Error surfaced cleanly in serverStatus
    } finally {
      setTesting(false);
    }
  };

  const handleClearArtCache = () => {
    localStorage.removeItem('mandotop_itunes_cache_v1');
    showToast('已清空封面元数据缓存，下次浏览将重新获取');
  };

  const switchServerType = (type: ServerType) => {
    updateField('type', type);
  };

  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = /^http:\/\//i.test(form.url.trim());

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">服务与设置</h1>
          <p className="page-subtitle">云端 24h 曲库 · 不开电脑听歌 · 私有服务器</p>
        </div>
      </header>

      {/* Cloud 24/7 Static Library Card (No PC Required) */}
      <form className="card" onSubmit={handleConnectCloud} style={{ borderColor: 'rgba(100,181,255,0.32)' }}>
        <h2 className="card-title">
          <Cloud size={18} color="#64b5ff" /> 云端 24 小时曲库（不开电脑也能听）
        </h2>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          支持 <strong>Cloudflare R2（免费 10GB + 免流量费）</strong>、阿里云 OSS、腾讯云 COS 或任意 HTTPS 静态目录。把电脑生成的 <code>cloud-bundle</code> 上传后，填入公网网址即可随时 5G/Wi-Fi 畅听。
        </p>

        {cloudStatus.state === 'connected' && cloudTracks.length > 0 && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(48,209,88,0.12)',
              border: '1px solid rgba(48,209,88,0.3)',
              marginBottom: 12,
              fontSize: 12.5,
              lineHeight: 1.55,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#6ee78e' }}>
              <CheckCircle2 size={15} />
              <span>已连接 {cloudStatus.libraryName || '云端曲库'}</span>
            </div>
            <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
              云端曲目：<strong>{cloudTracks.length}</strong> 首
              {cloudStatus.audioProfile ? ` (${cloudStatus.audioProfile})` : ''}
              {typeof cloudStatus.matchedTopCount === 'number'
                ? ` · 点亮 Top 80：${cloudStatus.matchedTopCount}/80`
                : ''}
            </div>
          </div>
        )}

        {cloudStatus.state === 'error' && cloudStatus.errorMessage && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(255,69,58,0.12)',
              border: '1px solid rgba(255,69,58,0.3)',
              marginBottom: 12,
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#ff6961' }}>
              <ShieldAlert size={15} />
              <span>云端曲库连接失败</span>
            </div>
            <div style={{ marginTop: 4 }}>{cloudStatus.errorMessage}</div>
          </div>
        )}

        <div className="form-grid">
          <label className="field-label">
            云端曲库公网网址（填根目录或 library.json 网址均可）
            <input
              className="field-input"
              type="url"
              placeholder="例如：https://pub-xxxxxxxx.r2.dev"
              value={cloudForm.baseUrl}
              onChange={(e) =>
                setCloudForm((prev) => ({ ...prev, baseUrl: e.target.value }))
              }
              autoCapitalize="none"
              required
            />
          </label>

          <label className="field-label">
            访问口令 Token（可选，如果配了防盗链/私有鉴权才需填写）
            <input
              className="field-input"
              type="password"
              placeholder="默认留空即可"
              value={cloudForm.accessToken || ''}
              onChange={(e) =>
                setCloudForm((prev) => ({ ...prev, accessToken: e.target.value }))
              }
              autoCapitalize="none"
            />
          </label>

          <div className="btn-row" style={{ marginTop: 4, marginBottom: 0 }}>
            <button className="btn-primary" type="submit" disabled={testingCloud}>
              {testingCloud ? (
                <>
                  <Loader2 size={16} className="spin" /> 同步云曲库中...
                </>
              ) : (
                '连接并同步云端曲库'
              )}
            </button>
            {cloudForm.baseUrl.trim() && (
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: '0 0 auto', padding: '0 12px' }}
                title="复制带云曲库参数的手机一键绑定链接"
                onClick={() => void handleCopyMagicLink()}
              >
                <Copy size={15} /> 一键链接
              </button>
            )}
            {cloudConfig.enabled && (
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: '0 0 72px', color: '#ff6b6b' }}
                onClick={disconnectCloudLibrary}
              >
                断开
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Hotspot & Full-Only Policy Card */}
      <div className="card">
        <h2 className="card-title">
          <Smartphone size={18} color="#30d158" /> 热点直连与纯完整版策略
        </h2>

        {networkInterfaces.length > 0 && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(48,209,88,0.1)',
              border: '1px solid rgba(48,209,88,0.25)',
              marginBottom: 12,
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            <div style={{ fontWeight: 700, color: '#6ee78e', marginBottom: 4 }}>
              当前 iPhone 访问地址（手机 Safari 直接打开）：
            </div>
            {networkInterfaces.map((item) => (
              <div key={item.url} style={{ fontFamily: 'monospace', fontSize: 13 }}>
                {item.isHotspot ? '🔥 手机热点直连：' : `局域网 (${item.iface})：`}
                <strong>{item.url}</strong>
              </div>
            ))}
          </div>
        )}

        <div className="switch-row">
          <div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              仅播完整版（彻底关闭 30 秒试听）
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>
              开启后只播放电脑曲库、Navidrome/Jellyfin 或本机离线完整歌曲，永不回退 30 秒试听
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={fullOnlyMode}
            className={`ios-switch ${fullOnlyMode ? 'on' : ''}`}
            onClick={() => {
              setFullOnlyMode(!fullOnlyMode);
              showToast(
                !fullOnlyMode
                  ? '已开启仅完整版模式（关闭 30 秒试听）'
                  : '已允许未匹配歌曲使用 30 秒试听',
              );
            }}
          />
        </div>

        <div
          style={{
            marginTop: 10,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>
              电脑本机曲库直连（已扫描 {pcTracks.length} 首完整版）
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-tertiary)',
                marginTop: 2,
                wordBreak: 'break-all',
              }}
            >
              {pcMusicDir || 'music/'}
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ flex: '0 0 auto', padding: '0 12px', height: 34, fontSize: 12.5 }}
            disabled={scanningPc}
            onClick={async () => {
              setScanningPc(true);
              const n = await refreshPcLibrary();
              setScanningPc(false);
              showToast(`重新扫描完成，当前电脑曲库共 ${n} 首完整版`);
            }}
          >
            {scanningPc ? '扫描中...' : '刷新扫描'}
          </button>
        </div>
      </div>

      {/* Connection Status Card */}
      {serverStatus.state === 'connected' && (
        <div
          className="card"
          style={{
            background: 'rgba(48, 209, 88, 0.12)',
            borderColor: 'rgba(48, 209, 88, 0.34)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <CheckCircle2 size={18} color="#6ee78e" />
            <strong>
              已连接 {serverStatus.serverName} ({serverStatus.serverVersion})
            </strong>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            同步曲目：<strong>{serverStatus.totalTracks ?? 0}</strong> 首 · 自动匹配华语 Top 80：
            <strong style={{ color: '#6ee78e' }}>
              {' '}
              {serverStatus.matchedTopCount ?? 0} / 80 首
            </strong>
          </div>
        </div>
      )}

      {serverStatus.state === 'error' && serverStatus.errorMessage && (
        <div
          className="card"
          style={{
            background: 'rgba(255, 69, 58, 0.12)',
            borderColor: 'rgba(255, 69, 58, 0.34)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <ShieldAlert size={18} color="#ff6961" />
            <strong>连接未成功</strong>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {serverStatus.errorMessage}
            <div style={{ marginTop: 6, color: 'rgba(255,255,255,0.75)' }}>
              排查建议：若出现跨域（CORS）或 HTTPS 混用 HTTP 报错，请打开下方「启用内置跨域代理」开关。
            </div>
          </div>
        </div>
      )}

      {/* Private Server Form */}
      <form className="card" onSubmit={handleConnect}>
        <h2 className="card-title">
          <Server size={18} color="#fa2d48" /> 私有音乐服务器配置
        </h2>

        <div className="segmented" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`segmented-btn ${form.type === 'subsonic' ? 'active' : ''}`}
            onClick={() => switchServerType('subsonic')}
          >
            Navidrome / Subsonic
          </button>
          <button
            type="button"
            className={`segmented-btn ${form.type === 'jellyfin' ? 'active' : ''}`}
            onClick={() => switchServerType('jellyfin')}
          >
            Jellyfin
          </button>
        </div>

        <div className="form-grid">
          <label className="field-label">
            服务器地址（公网域名或局域网 IP:端口）
            <input
              className="field-input"
              type="url"
              placeholder={
                form.type === 'subsonic'
                  ? '例如：https://music.yourdomain.com 或 http://192.168.1.10:4533'
                  : '例如：https://jf.yourdomain.com 或 http://192.168.1.10:8096'
              }
              value={form.url}
              onChange={(e) => updateField('url', e.target.value)}
              required
            />
          </label>

          <label className="field-label">
            用户名
            <input
              className="field-input"
              placeholder="输入服务器登录用户名"
              value={form.username}
              onChange={(e) => updateField('username', e.target.value)}
              autoCapitalize="none"
            />
          </label>

          <label className="field-label">
            密码
            <input
              className="field-input"
              type="password"
              placeholder={
                form.type === 'jellyfin'
                  ? '输入密码（如已填下方 API Key 可留空）'
                  : '输入登录密码（本地仅保存于你的手机浏览器）'
              }
              value={form.password}
              onChange={(e) => updateField('password', e.target.value)}
            />
          </label>

          {form.type === 'jellyfin' && (
            <label className="field-label">
              Jellyfin API Key（可选，留空则用账号密码自动登录）
              <input
                className="field-input"
                placeholder="控制台 → API 密钥 中生成"
                value={form.apiKey || ''}
                onChange={(e) => updateField('apiKey', e.target.value)}
                autoCapitalize="none"
              />
            </label>
          )}

          <label className="field-label">
            5G / 移动网络音质策略
            <select
              className="field-select"
              value={form.maxBitRate}
              onChange={(e) =>
                updateField('maxBitRate', Number(e.target.value) as MaxBitRate)
              }
            >
              <option value={0}>原音无损直出（Wi-Fi 推荐）</option>
              <option value={320}>320 kbps · 极高音质 MP3</option>
              <option value={192}>192 kbps · 5G 均衡流畅推荐</option>
              <option value={128}>128 kbps · 省流量模式</option>
            </select>
          </label>

          <div className="switch-row">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>启用内置跨域代理 (/api/proxy)</div>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>
                部署到 Vercel / Cloudflare 后如遇 CORS 或 HTTP 混用拦截，请开启此项
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.useProxy}
              className={`ios-switch ${form.useProxy ? 'on' : ''}`}
              onClick={() => updateField('useProxy', !form.useProxy)}
            />
          </div>

          {isHttpsPage && isHttpTarget && !form.useProxy && (
            <div
              style={{
                fontSize: 12,
                color: '#ffd60a',
                background: 'rgba(255,214,10,0.1)',
                padding: '8px 10px',
                borderRadius: 10,
                lineHeight: 1.45,
              }}
            >
              提示：当前页面为 HTTPS，而目标服务器为 HTTP，iOS Safari 会拦截混合内容。建议开启上方「内置跨域代理」或为私有音乐服配置 HTTPS。
            </div>
          )}

          {form.useProxy && (
            <label className="field-label">
              自定义代理地址（留空默认使用本站点内置 /api/proxy）
              <input
                className="field-input"
                placeholder="/api/proxy"
                value={form.customProxyUrl}
                onChange={(e) => updateField('customProxyUrl', e.target.value)}
              />
            </label>
          )}

          {form.type === 'subsonic' && (
            <div className="switch-row">
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>兼容旧版 Subsonic 认证</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>
                  默认使用更安全的 MD5 加盐 Token（Navidrome 推荐关闭此项）
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(form.legacyAuth)}
                className={`ios-switch ${form.legacyAuth ? 'on' : ''}`}
                onClick={() => updateField('legacyAuth', !form.legacyAuth)}
              />
            </div>
          )}

          <div className="btn-row" style={{ marginTop: 6, marginBottom: 0 }}>
            <button className="btn-primary" type="submit" disabled={testing}>
              {testing ? (
                <>
                  <Loader2 size={16} className="spin" /> 正在连接与匹配...
                </>
              ) : (
                '测试连接并同步曲库'
              )}
            </button>
            {serverStatus.state === 'connected' && (
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: '0 0 96px', color: '#ff6b6b' }}
                onClick={disconnectServer}
              >
                断开
              </button>
            )}
          </div>
        </div>
      </form>

      {/* iPhone PWA Guide */}
      <div className="card">
        <h2 className="card-title">
          <Smartphone size={18} color="#0a84ff" /> iPhone 像原生 App 一样运行指南
        </h2>
        <ol
          style={{
            margin: 0,
            paddingLeft: 18,
            fontSize: 13,
            lineHeight: 1.75,
            color: 'var(--text-secondary)',
          }}
        >
          <li>在 iPhone 上用自带 <strong>Safari 浏览器</strong>打开本应用网址。</li>
          <li>点击底部工具栏中间的<strong>「分享」按钮（向上箭头）</strong>。</li>
          <li>下滑选择<strong>「添加到主屏幕」</strong>→ 点击右上角「添加」。</li>
          <li>从桌面图标启动即可享受<strong>无地址栏全屏、锁屏封面切歌与 AirPods 线控</strong>。</li>
        </ol>
      </div>

      {/* Public 5G Deploy Guide */}
      <div className="card">
        <h2 className="card-title">
          <Globe size={18} color="#bf5af2" /> 出门 5G 听歌 & 一键公网部署
        </h2>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
          <p style={{ margin: '0 0 8px' }}>
            本项目已内置 <code>vercel.json</code>、<code>api/proxy.ts</code> 与 Cloudflare Pages
            的 <code>functions/api/proxy.ts</code>：
          </p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              <strong>家内局域网：</strong>电脑运行 <code>npm run dev</code>，iPhone 连同一 Wi-Fi 打开局域网地址即可。
            </li>
            <li>
              <strong>出门用 5G：</strong>将项目推送 GitHub 并免费部署到 Vercel 或 Cloudflare Pages，同时确保你的 Navidrome / Jellyfin 已通过公网域名、Cloudflare Tunnel 或 Tailscale 访问。
            </li>
            <li>
              <strong>地铁/飞行离线：</strong>在连 Wi-Fi 时把常听歌曲点「离线缓存」，即可完全零流量离线畅听。
            </li>
          </ul>
        </div>
      </div>

      {/* Cache & Storage */}
      <div className="card">
        <h2 className="card-title">
          <Cloud size={18} color="#30d158" /> 歌单导入与缓存管理
        </h2>
        <div
          style={{
            fontSize: 13,
            color: 'var(--text-secondary)',
            marginBottom: 12,
          }}
        >
          本机离线音频占用：<strong>{formatBytes(totalOfflineBytes)}</strong>（{offlineItems.length} 首）
        </div>

        <input
          ref={listen1InputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const text = await file.text();
              importListen1Json(text);
            } catch (err) {
              showToast(
                err instanceof Error ? err.message : '导入 Listen 1 JSON 失败',
              );
            } finally {
              e.target.value = '';
            }
          }}
        />

        <button
          type="button"
          className="btn-secondary"
          style={{ width: '100%', marginBottom: 10, fontSize: 13.5 }}
          onClick={() => listen1InputRef.current?.click()}
        >
          <FileJson size={16} color="#64b5ff" /> 导入 Listen 1 备份歌单 (.json)
        </button>

        <div className="btn-row" style={{ marginBottom: 0 }}>
          <button
            className="btn-secondary"
            style={{ fontSize: 13 }}
            onClick={handleClearArtCache}
          >
            重置封面缓存
          </button>
          <button
            className="btn-secondary"
            style={{ fontSize: 13, color: '#ff6b6b' }}
            disabled={offlineItems.length === 0}
            onClick={() => void clearOfflineCache()}
          >
            <Trash2 size={15} /> 清空离线音频
          </button>
        </div>
      </div>
    </div>
  );
};
