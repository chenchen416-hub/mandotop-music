import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Play,
  Server,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ARTIST_SPOTLIGHTS,
  CURATED_PLAYLISTS,
} from '../data/mandopopTop';
import type { Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { TrackRow } from '../components/TrackRow';
import type { PlaylistSheetData } from '../components/PlaylistSheet';

interface DiscoverViewProps {
  onOpenPlaylist: (data: PlaylistSheetData) => void;
  onGoToCharts: () => void;
  onGoToSettings: () => void;
  onMoreTrack: (track: Track) => void;
}

const YEARS = Array.from({ length: 20 }, (_, i) => 2006 + i);

function isIosSafariNotStandalone(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  return isIos && !isStandalone;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  onOpenPlaylist,
  onGoToCharts,
  onGoToSettings,
  onMoreTrack,
}) => {
  const {
    topTracks,
    serverTracks,
    cloudTracks,
    pcTracks,
    serverStatus,
    playQueue,
    requestArtworkForTracks,
    hasFullSource,
  } = useMusic();

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [hideInstallTip, setHideInstallTip] = useState(
    () => localStorage.getItem('mandotop_hide_ios_tip') === '1',
  );

  const showIosTip = useMemo(
    () => !hideInstallTip && isIosSafariNotStandalone(),
    [hideInstallTip],
  );

  const yearTracks = useMemo(() => {
    if (!selectedYear) return [];
    const list = topTracks.filter((t) => t.year === selectedYear);
    if (list.length > 0) requestArtworkForTracks(list);
    return list;
  }, [selectedYear, topTracks, requestArtworkForTracks]);

  const artistCoverMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of topTracks) {
      if (!t.coverUrl) continue;
      for (const sp of ARTIST_SPOTLIGHTS) {
        if (!map.has(sp.name) && t.artist.includes(sp.name.replace('G.E.M. ', ''))) {
          map.set(sp.name, t.coverUrl);
        }
      }
    }
    return map;
  }, [topTracks]);

  const openArtist = (artistName: string, color: string, tag: string) => {
    const key = artistName.replace('G.E.M. ', '');
    const curatedMatches = topTracks.filter((t) => t.artist.includes(key));
    const extraFullMatches = [...serverTracks, ...cloudTracks, ...pcTracks].filter(
      (st) =>
        st.artist.includes(key) &&
        !curatedMatches.some(
          (ct) =>
            (st.serverTrackId && ct.serverTrackId === st.serverTrackId) ||
            (st.cloudStreamUrl && ct.cloudStreamUrl === st.cloudStreamUrl) ||
            (st.pcTrackId && ct.pcTrackId === st.pcTrackId),
        ),
    );
    const merged = [...curatedMatches, ...extraFullMatches];
    onOpenPlaylist({
      title: artistName,
      subtitle: `${tag} · 20年代表作`,
      description: `汇集 ${artistName} 近20年华语 Top 精选${extraFullMatches.length > 0 ? `及你的完整曲库中额外 ${extraFullMatches.length} 首完整曲目` : ''}。`,
      gradient: [color, '#111827'],
      tracks: merged,
    });
  };

  const isConnected = serverStatus.state === 'connected';
  const fullTopCount = topTracks.filter(hasFullSource).length;
  const hasAnyFullLibrary =
    isConnected || cloudTracks.length > 0 || pcTracks.length > 0;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">华语拾光</h1>
          <p className="page-subtitle">近 20 年华语乐坛 Top 金曲 · 2006–2026</p>
        </div>

        <button
          className={`status-pill ${hasAnyFullLibrary ? 'connected' : ''}`}
          onClick={onGoToSettings}
        >
          <span className="status-dot" />
          {isConnected
            ? `${serverStatus.serverName || '私有库'} · 完整版 ${fullTopCount}/80`
            : cloudTracks.length > 0
              ? `云端曲库 · ${cloudTracks.length} 首完整版`
              : pcTracks.length > 0
                ? `电脑曲库 · ${pcTracks.length} 首完整版`
                : '关联完整曲库'}
        </button>
      </header>

      {showIosTip && (
        <div className="install-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Smartphone size={20} color="#ff4d6a" />
            <div style={{ fontSize: 12.5, lineHeight: 1.4 }}>
              <strong>安装到 iPhone 主屏幕：</strong>
              点击 Safari 底部「分享」→「添加到主屏幕」，即可全屏无地址栏运行并支持锁屏切歌。
            </div>
          </div>
          <button
            className="icon-btn"
            aria-label="关闭提示"
            onClick={() => {
              setHideInstallTip(true);
              localStorage.setItem('mandotop_hide_ios_tip', '1');
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {!hasAnyFullLibrary && (
        <div
          className="card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            background:
              'linear-gradient(135deg, rgba(48,209,88,0.11), rgba(10,132,255,0.08))',
            borderColor: 'rgba(48,209,88,0.22)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Server size={20} color="#6ee78e" style={{ flexShrink: 0 }} />
            <div style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text)' }}>纯完整版模式已开启（已关闭 30 秒试听）</strong>
              <div>将完整版 MP3/FLAC 放入电脑 music 目录，或连接 Navidrome / Jellyfin 即可全曲播放。</div>
            </div>
          </div>
          <button
            className="btn-primary"
            style={{ flex: '0 0 auto', padding: '0 14px', height: 34, fontSize: 12.5 }}
            onClick={onGoToSettings}
          >
            查看配置
          </button>
        </div>
      )}

      {/* Editorial Hero Playlists */}
      <section className="section-block">
        <div className="section-head">
          <h2 className="section-title">二十年主题歌单</h2>
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
            左右滑动探索
          </span>
        </div>

        <div className="h-scroll">
          {CURATED_PLAYLISTS.map((pl) => {
            const tracks = pl.filter(topTracks);
            return (
              <div
                key={pl.id}
                className="hero-card"
                role="button"
                tabIndex={0}
                style={{
                  background: `linear-gradient(135deg, ${pl.gradient[0]}, ${pl.gradient[1]})`,
                }}
                onClick={() =>
                  onOpenPlaylist({
                    title: pl.title,
                    subtitle: pl.subtitle,
                    description: pl.description,
                    gradient: pl.gradient,
                    tracks,
                  })
                }
              >
                <span className="hero-badge">{pl.badge}</span>
                <div>
                  <div className="hero-card-title">{pl.title}</div>
                  <div className="hero-card-sub">{pl.subtitle}</div>
                </div>
                <div className="hero-card-foot">
                  <span>{tracks.length} 首精选</span>
                  <button
                    className="hero-play-fab"
                    aria-label={`播放 ${pl.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playQueue(tracks, 0, false);
                    }}
                  >
                    <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive 2006-2025 Year Timeline */}
      <section className="section-block">
        <div className="section-head">
          <h2 className="section-title">年份时光机</h2>
          {selectedYear && (
            <button
              className="section-action"
              onClick={() => setSelectedYear(null)}
            >
              收起 {selectedYear}
            </button>
          )}
        </div>

        <div className="h-scroll">
          {YEARS.map((y) => (
            <button
              key={y}
              className={`year-pill ${selectedYear === y ? 'active' : ''}`}
              onClick={() => setSelectedYear((prev) => (prev === y ? null : y))}
            >
              {y}
            </button>
          ))}
        </div>

        {selectedYear && (
          <div className="card" style={{ marginTop: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>
                  {selectedYear} 华语年度代表金曲
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  收录 {yearTracks.length} 首当年现象级作品
                </div>
              </div>
              {yearTracks.length > 0 && (
                <button
                  className="btn-primary"
                  style={{ flex: '0 0 auto', height: 34, padding: '0 14px', fontSize: 12.5 }}
                  onClick={() => playQueue(yearTracks, 0, false)}
                >
                  <Play size={13} fill="currentColor" /> 播放该年
                </button>
              )}
            </div>
            <div className="track-list">
              {yearTracks.map((track) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  listContext={yearTracks}
                  showRank
                  onMore={onMoreTrack}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Artist Spotlights */}
      <section className="section-block">
        <div className="section-head">
          <h2 className="section-title">华语时代代表歌手</h2>
        </div>

        <div className="h-scroll">
          {ARTIST_SPOTLIGHTS.map((artist) => {
            const img = artistCoverMap.get(artist.name);
            return (
              <button
                key={artist.name}
                className="artist-chip"
                onClick={() => openArtist(artist.name, artist.color, artist.tag)}
              >
                <div
                  className="artist-avatar"
                  style={{
                    background: `linear-gradient(135deg, ${artist.color}, #181822)`,
                  }}
                >
                  {img ? (
                    <img src={img} alt={artist.name} loading="lazy" />
                  ) : (
                    artist.name.slice(0, 1)
                  )}
                </div>
                <span className="artist-name">{artist.name}</span>
                <span className="artist-tag">{artist.tag}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Top 12 Preview Chart */}
      <section className="section-block">
        <div className="section-head">
          <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={18} color="#fa2d48" /> 华语 20 年殿堂 Top 12
          </h2>
          <button className="section-action" onClick={onGoToCharts}>
            全部 80 首 <ChevronRight size={15} />
          </button>
        </div>

        <div className="btn-row">
          <button
            className="btn-primary"
            onClick={() => playQueue(topTracks, 0, false)}
          >
            <Play size={16} fill="currentColor" /> 顺序播放 Top 80
          </button>
          <button
            className="btn-secondary"
            onClick={() => playQueue(topTracks, 0, true)}
          >
            随机漫游 20 年
          </button>
        </div>

        <div className="track-list">
          {topTracks.slice(0, 12).map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              listContext={topTracks}
              showRank
              onMore={onMoreTrack}
            />
          ))}
        </div>
      </section>
    </div>
  );
};
