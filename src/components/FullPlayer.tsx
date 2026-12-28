import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Heart,
  ListMusic,
  Loader2,
  MessageSquareQuote,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useMusic } from '../context/MusicContext';
import { findActiveLyricIndex } from '../utils/lyrics';
import { Artwork } from './Artwork';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface FullPlayerProps {
  onOpenServerSettings: () => void;
}

export const FullPlayer: React.FC<FullPlayerProps> = ({
  onOpenServerSettings,
}) => {
  const {
    currentTrack,
    queue,
    currentIndex,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    playbackModeLabel,
    shuffle,
    repeatMode,
    sleepMinutesLeft,
    lyrics,
    lyricsLoading,
    playerExpanded,
    setPlayerExpanded,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    playQueue,
    toggleShuffle,
    cycleRepeatMode,
    setSleepTimer,
    favoriteIds,
    toggleFavorite,
    serverConfig,
    offlineIds,
    cachingTrackIds,
    cacheTrackOffline,
  } = useMusic();

  const [panelMode, setPanelMode] = useState<'cover' | 'lyrics' | 'queue'>('cover');
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);

  const activeLyricIdx = findActiveLyricIndex(lyrics, currentTime);

  useEffect(() => {
    if (panelMode === 'lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLyricIdx, panelMode]);

  if (!playerExpanded || !currentTrack) return null;

  const isLoved = favoriteIds.has(currentTrack.id);
  const isOffline = offlineIds.has(currentTrack.id);
  const isCaching = cachingTrackIds.has(currentTrack.id);
  const canOfflineCache = Boolean(
    currentTrack.cloudStreamUrl ||
      currentTrack.pcTrackId ||
      (currentTrack.serverTrackId && serverConfig.enabled),
  );
  const isPreviewMode = playbackModeLabel.includes('试听');

  const ambientStyle: React.CSSProperties = {
    background: `
      radial-gradient(circle at 24% 22%, ${currentTrack.palette[0]} 0%, transparent 56%),
      radial-gradient(circle at 78% 34%, ${currentTrack.palette[1]} 0%, transparent 54%),
      radial-gradient(circle at 48% 82%, ${currentTrack.palette[2]} 0%, transparent 60%)
    `,
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // Swipe down to minimize
    if (dy > 95 && Math.abs(dy) > Math.abs(dx) * 1.4 && panelMode === 'cover') {
      setPlayerExpanded(false);
      return;
    }
    // Horizontal swipe on cover to skip tracks
    if (panelMode === 'cover' && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) nextTrack();
      else prevTrack();
    }
  };

  const searchQuery = encodeURIComponent(
    `${currentTrack.title} ${currentTrack.artist}`,
  );

  return (
    <div
      className="full-player-backdrop"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="ambient-mesh" style={ambientStyle} />
      <div className="full-player-scrim" />

      <div className="full-player-content">
        <div
          className="drag-pill"
          role="button"
          tabIndex={0}
          aria-label="收起播放器"
          onClick={() => setPlayerExpanded(false)}
        />

        <div className="fp-topbar">
          <button
            className="icon-btn"
            style={{ color: '#fff' }}
            aria-label="收起"
            onClick={() => setPlayerExpanded(false)}
          >
            <ChevronDown size={24} />
          </button>

          <div
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              background: 'rgba(255,255,255,0.12)',
              backdropFilter: 'blur(12px)',
              fontSize: 11.5,
              fontWeight: 700,
              color: 'rgba(255,255,255,0.92)',
            }}
          >
            {playbackModeLabel || '华语拾光'}
          </div>

          <button
            className="icon-btn"
            style={{ color: sleepMinutesLeft ? '#ffd60a' : '#fff' }}
            aria-label="定时关闭"
            onClick={() => setShowSleepMenu((s) => !s)}
          >
            <Clock size={20} />
          </button>
        </div>

        {showSleepMenu && (
          <div
            className="card"
            style={{
              marginBottom: 10,
              padding: 10,
              background: 'rgba(18,18,26,0.85)',
              backdropFilter: 'blur(16px)',
            }}
          >
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
              定时暂停播放 {sleepMinutesLeft ? `（剩余 ${sleepMinutesLeft} 分钟）` : ''}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[15, 30, 45, 60].map((m) => (
                <button
                  key={m}
                  className="chip"
                  onClick={() => {
                    setSleepTimer(m);
                    setShowSleepMenu(false);
                  }}
                >
                  {m} 分钟
                </button>
              ))}
              {sleepMinutesLeft && (
                <button
                  className="chip active"
                  onClick={() => {
                    setSleepTimer(null);
                    setShowSleepMenu(false);
                  }}
                >
                  取消定时
                </button>
              )}
            </div>
          </div>
        )}

        {/* Center Stage: Cover / Lyrics / Queue */}
        <div className="fp-stage">
          {panelMode === 'cover' && (
            <>
              <div className={`fp-artwork-wrap ${isPlaying ? '' : 'paused'}`}>
                <Artwork track={currentTrack} radius={20} />
              </div>

              <div className="fp-info-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h2 className="fp-title">{currentTrack.title}</h2>
                  <p className="fp-artist">
                    {currentTrack.artist} · {currentTrack.album} ({currentTrack.year})
                  </p>
                </div>

                <button
                  className={`icon-btn ${isLoved ? 'loved' : ''}`}
                  style={{ width: 42, height: 42 }}
                  aria-label="收藏"
                  onClick={() => toggleFavorite(currentTrack.id)}
                >
                  <Heart size={22} fill={isLoved ? 'currentColor' : 'none'} />
                </button>
              </div>

              {lyrics.length > 0 && (
                <button
                  type="button"
                  className="fp-lyric-preview"
                  onClick={() => setPanelMode('lyrics')}
                  title="点击查看完整滚动歌词"
                >
                  {activeLyricIdx >= 0
                    ? lyrics[activeLyricIdx].text
                    : lyrics[0].text}
                </button>
              )}

              {isPreviewMode && (
                <div className="preview-notice">
                  <span>当前为 Apple 30秒官方试听</span>
                  <div className="preview-notice-links">
                    <button
                      className="preview-link-btn"
                      onClick={() => {
                        setPlayerExpanded(false);
                        onOpenServerSettings();
                      }}
                    >
                      连私有库听全曲
                    </button>
                    <a
                      className="preview-link-btn"
                      href={
                        currentTrack.appleMusicUrl ||
                        `https://music.apple.com/cn/search?term=${searchQuery}`
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Apple Music
                    </a>
                  </div>
                </div>
              )}
            </>
          )}

          {panelMode === 'lyrics' && (
            <div className="fp-scroll-panel">
              {currentTrack.note && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 14,
                    background: 'rgba(255,255,255,0.09)',
                    marginBottom: 16,
                    fontSize: 13.5,
                    lineHeight: 1.55,
                    color: 'rgba(255,255,255,0.9)',
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'rgba(255,255,255,0.55)',
                      marginBottom: 4,
                    }}
                  >
                    华语拾光乐评 · {currentTrack.year}
                  </div>
                  {currentTrack.note}
                </div>
              )}

              {lyricsLoading ? (
                <div className="empty-state">
                  <Loader2 size={24} className="spin" />
                  <p>正在加载同步滚动歌词...</p>
                </div>
              ) : lyrics.length > 0 ? (
                lyrics.map((line, i) => {
                  const isActive = i === activeLyricIdx;
                  return (
                    <div
                      key={`${line.time}-${i}`}
                      ref={isActive ? activeLyricRef : undefined}
                      className={`lyric-line ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        if (line.time >= 0) seekTo(line.time);
                      }}
                    >
                      {line.text}
                    </div>
                  );
                })
              ) : (
                <div className="empty-state" style={{ color: 'rgba(255,255,255,0.7)' }}>
                  <p style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>
                    {currentTrack.title} — {currentTrack.artist}
                  </p>
                  <p>
                    暂未找到该曲目的同步歌词文件（在电脑曲库音频同目录放入同名 .lrc 即可自动滚动显示）。
                  </p>
                </div>
              )}
            </div>
          )}

          {panelMode === 'queue' && (
            <div className="fp-scroll-panel">
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: 'rgba(255,255,255,0.6)',
                  marginBottom: 10,
                }}
              >
                待播列表（{queue.length} 首）
              </div>
              {queue.map((item, idx) => (
                <div
                  key={`${item.id}-${idx}`}
                  className={`track-row ${idx === currentIndex ? 'active' : ''}`}
                  onClick={() => playQueue(queue, idx, false)}
                  style={{ cursor: 'pointer' }}
                >
                  <Artwork track={item} size={42} radius={8} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="track-title" style={{ fontSize: 14 }}>
                      {item.title}
                    </div>
                    <div className="track-sub" style={{ fontSize: 12 }}>
                      {item.artist} · {item.year}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Scrubber */}
        <div className="fp-scrubber">
          <input
            type="range"
            className="fp-range"
            min={0}
            max={duration || 1}
            step={0.5}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => seekTo(Number(e.target.value))}
          />
          <div className="fp-times">
            <span>{formatTime(currentTime)}</span>
            <span>-{formatTime(Math.max(0, (duration || 0) - currentTime))}</span>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="fp-controls">
          <button
            className="icon-btn"
            style={{ color: shuffle ? '#ff4d6a' : 'rgba(255,255,255,0.7)' }}
            aria-label="随机播放"
            onClick={toggleShuffle}
          >
            <Shuffle size={20} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 48, height: 48, color: '#fff' }}
            aria-label="上一首"
            onClick={prevTrack}
          >
            <SkipBack size={28} fill="currentColor" />
          </button>

          <button
            className="fp-play-btn"
            aria-label={isPlaying ? '暂停' : '播放'}
            onClick={togglePlayPause}
          >
            {isLoadingAudio ? (
              <Loader2 size={28} className="spin" />
            ) : isPlaying ? (
              <Pause size={30} fill="currentColor" />
            ) : (
              <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />
            )}
          </button>

          <button
            className="icon-btn"
            style={{ width: 48, height: 48, color: '#fff' }}
            aria-label="下一首"
            onClick={nextTrack}
          >
            <SkipForward size={28} fill="currentColor" />
          </button>

          <button
            className="icon-btn"
            style={{
              color: repeatMode !== 'off' ? '#ff4d6a' : 'rgba(255,255,255,0.7)',
            }}
            aria-label="循环模式"
            onClick={cycleRepeatMode}
          >
            {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
          </button>
        </div>

        {/* Bottom Switcher Bar */}
        <div className="fp-footer-actions">
          <button
            className={`fp-foot-btn ${panelMode === 'lyrics' ? 'active' : ''}`}
            onClick={() =>
              setPanelMode((m) => (m === 'lyrics' ? 'cover' : 'lyrics'))
            }
          >
            <MessageSquareQuote size={20} />
            <span>歌词 / 乐评</span>
          </button>

          {canOfflineCache && (
            <button
              className={`fp-foot-btn ${isOffline ? 'active' : ''}`}
              onClick={() => {
                if (!isOffline) void cacheTrackOffline(currentTrack);
              }}
            >
              {isCaching ? (
                <Loader2 size={20} className="spin" />
              ) : isOffline ? (
                <CheckCircle2 size={20} color="#64b5ff" />
              ) : (
                <Download size={20} />
              )}
              <span>{isOffline ? '已离线' : '离线缓存'}</span>
            </button>
          )}

          <button
            className={`fp-foot-btn ${panelMode === 'queue' ? 'active' : ''}`}
            onClick={() =>
              setPanelMode((m) => (m === 'queue' ? 'cover' : 'queue'))
            }
          >
            <ListMusic size={20} />
            <span>待播 ({queue.length})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
