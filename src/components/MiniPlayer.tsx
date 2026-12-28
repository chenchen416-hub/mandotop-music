import React from 'react';
import { Loader2, Pause, Play, SkipForward } from 'lucide-react';
import { useMusic } from '../context/MusicContext';
import { Artwork } from './Artwork';

export const MiniPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    togglePlayPause,
    nextTrack,
    setPlayerExpanded,
  } = useMusic();

  if (!currentTrack) return null;

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="mini-player-dock">
      <div
        className="mini-player"
        role="button"
        tabIndex={0}
        onClick={() => setPlayerExpanded(true)}
      >
        <Artwork track={currentTrack} size={46} radius={10} />

        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="track-title" style={{ fontSize: 14.5 }}>
            {currentTrack.title}
          </div>
          <div className="track-sub" style={{ fontSize: 12 }}>
            {currentTrack.artist} · {currentTrack.year}
          </div>
        </div>

        <button
          className="icon-btn"
          style={{ width: 40, height: 40, color: '#fff' }}
          aria-label={isPlaying ? '暂停' : '播放'}
          onClick={(e) => {
            e.stopPropagation();
            togglePlayPause();
          }}
        >
          {isLoadingAudio ? (
            <Loader2 size={21} className="spin" />
          ) : isPlaying ? (
            <Pause size={22} fill="currentColor" />
          ) : (
            <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
          )}
        </button>

        <button
          className="icon-btn"
          style={{ width: 38, height: 38, color: '#fff' }}
          aria-label="下一首"
          onClick={(e) => {
            e.stopPropagation();
            nextTrack();
          }}
        >
          <SkipForward size={20} fill="currentColor" />
        </button>

        <div className="mini-progress-line">
          <div className="mini-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>
    </div>
  );
};
