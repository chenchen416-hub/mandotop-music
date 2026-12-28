import React from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  Loader2,
  MoreHorizontal,
} from 'lucide-react';
import type { Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { Artwork } from './Artwork';

interface TrackRowProps {
  track: Track;
  listContext?: Track[];
  showRank?: boolean;
  onMore?: (track: Track) => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  listContext,
  showRank = false,
  onMore,
}) => {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlayPause,
    favoriteIds,
    toggleFavorite,
    offlineIds,
    cachingTrackIds,
    cacheTrackOffline,
    serverConfig,
    fullOnlyMode,
  } = useMusic();

  const isCurrent = currentTrack?.id === track.id;
  const isLoved = favoriteIds.has(track.id);
  const isOffline = offlineIds.has(track.id) || track.offlineCached;
  const isCaching = cachingTrackIds.has(track.id);
  const hasServerStream = Boolean(track.serverTrackId && serverConfig.enabled);
  const hasCloudStream = Boolean(track.cloudStreamUrl);
  const hasPcStream = Boolean(track.pcTrackId);
  const hasRemoteFullStream = hasServerStream || hasCloudStream || hasPcStream;

  const handleTap = () => {
    if (isCurrent) {
      togglePlayPause();
    } else {
      playTrack(track, listContext);
    }
  };

  const rankClass =
    track.rank === 1
      ? 'top-1'
      : track.rank === 2
        ? 'top-2'
        : track.rank === 3
          ? 'top-3'
          : '';

  return (
    <div className={`track-row ${isCurrent ? 'active' : ''}`}>
      {showRank && track.rank !== undefined && (
        <div className={`track-rank ${rankClass}`}>{track.rank}</div>
      )}

      <div className="track-art-wrap" onClick={handleTap} role="button" tabIndex={0}>
        <Artwork track={track} size={48} radius={10} />
        {isCurrent && (
          <div className="track-playing-overlay">
            <span className={`eq-bar ${isPlaying ? '' : 'paused'}`} />
            <span className={`eq-bar ${isPlaying ? '' : 'paused'}`} />
            <span className={`eq-bar ${isPlaying ? '' : 'paused'}`} />
          </div>
        )}
      </div>

      <div className="track-meta" onClick={handleTap}>
        <div className="track-title-line">
          <span className="track-title">{track.title}</span>
          {isOffline ? (
            <span className="badge badge-offline">离线完整版</span>
          ) : hasServerStream ? (
            <span className="badge badge-server">
              {track.serverFormat || '私有库'}
            </span>
          ) : hasCloudStream ? (
            <span className="badge badge-server">
              {track.serverFormat ? `云端·${track.serverFormat}` : '云端完整版'}
            </span>
          ) : hasPcStream ? (
            <span className="badge badge-server">
              {track.serverFormat ? `电脑·${track.serverFormat}` : '电脑完整版'}
            </span>
          ) : fullOnlyMode ? (
            <span className="badge badge-preview">待关联完整版</span>
          ) : (
            <span className="badge badge-preview">试听</span>
          )}
        </div>
        <div className="track-sub">
          {track.artist} · {track.album} · {track.year}
        </div>
      </div>

      <div className="track-actions">
        {hasRemoteFullStream && !isOffline && (
          <button
            className="icon-btn"
            aria-label="离线缓存"
            title="离线缓存到手机"
            onClick={(e) => {
              e.stopPropagation();
              void cacheTrackOffline(track);
            }}
          >
            {isCaching ? (
              <Loader2 size={17} className="spin" />
            ) : (
              <Download size={17} />
            )}
          </button>
        )}

        {isOffline && (
          <span className="icon-btn" title="已离线缓存" style={{ color: '#64b5ff' }}>
            <CheckCircle2 size={16} />
          </span>
        )}

        <button
          className={`icon-btn ${isLoved ? 'loved' : ''}`}
          aria-label={isLoved ? '取消收藏' : '收藏'}
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(track.id);
          }}
        >
          <Heart size={17} fill={isLoved ? 'currentColor' : 'none'} />
        </button>

        {onMore && (
          <button
            className="icon-btn"
            aria-label="更多操作"
            onClick={(e) => {
              e.stopPropagation();
              onMore(track);
            }}
          >
            <MoreHorizontal size={18} />
          </button>
        )}
      </div>
    </div>
  );
};
