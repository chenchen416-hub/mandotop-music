import React, { useEffect } from 'react';
import { Download, Loader2, Play, Shuffle, X } from 'lucide-react';
import type { Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { TrackRow } from './TrackRow';

export interface PlaylistSheetData {
  title: string;
  subtitle?: string;
  description?: string;
  gradient?: [string, string];
  tracks: Track[];
  loading?: boolean;
}

interface PlaylistSheetProps {
  data: PlaylistSheetData | null;
  onClose: () => void;
  onMoreTrack: (track: Track) => void;
}

export const PlaylistSheet: React.FC<PlaylistSheetProps> = ({
  data,
  onClose,
  onMoreTrack,
}) => {
  const {
    playQueue,
    requestArtworkForTracks,
    serverConfig,
    offlineIds,
    cacheTrackOffline,
    showToast,
  } = useMusic();

  useEffect(() => {
    if (data && data.tracks.length > 0) {
      requestArtworkForTracks(data.tracks.slice(0, 20));
    }
  }, [data, requestArtworkForTracks]);

  if (!data) return null;

  const grad = data.gradient || ['#fa2d48', '#312e81'];
  const cacheable = data.tracks.filter(
    (t) =>
      (t.cloudStreamUrl || t.pcTrackId || (t.serverTrackId && serverConfig.enabled)) &&
      !offlineIds.has(t.id),
  );

  const handleBatchCache = async () => {
    const batch = cacheable.slice(0, 10);
    if (batch.length === 0) return;
    showToast(`开始离线缓存 ${batch.length} 首歌曲...`);
    for (const track of batch) {
      await cacheTrackOffline(track);
    }
  };

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drag-pill" />

        <div
          style={{
            borderRadius: 18,
            padding: 18,
            marginBottom: 14,
            background: `linear-gradient(135deg, ${grad[0]}, ${grad[1]})`,
            position: 'relative',
          }}
        >
          <button
            className="icon-btn"
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              background: 'rgba(0,0,0,0.28)',
              color: '#fff',
            }}
            aria-label="关闭"
            onClick={onClose}
          >
            <X size={18} />
          </button>

          {data.subtitle && (
            <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
              {data.subtitle}
            </div>
          )}
          <h3 style={{ margin: '4px 0 6px', fontSize: 23, fontWeight: 800 }}>
            {data.title}
          </h3>
          {data.description && (
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                lineHeight: 1.45,
                color: 'rgba(255,255,255,0.88)',
              }}
            >
              {data.description}
            </p>
          )}
          <div style={{ marginTop: 10, fontSize: 12, opacity: 0.8, fontWeight: 600 }}>
            共 {data.tracks.length} 首歌曲
          </div>
        </div>

        <div className="btn-row">
          <button
            className="btn-primary"
            disabled={data.tracks.length === 0}
            onClick={() => playQueue(data.tracks, 0, false)}
          >
            <Play size={16} fill="currentColor" /> 全部播放
          </button>
          <button
            className="btn-secondary"
            disabled={data.tracks.length === 0}
            onClick={() => playQueue(data.tracks, 0, true)}
          >
            <Shuffle size={16} /> 随机播放
          </button>
        </div>

        {cacheable.length > 0 && (
          <button
            className="btn-secondary"
            style={{ width: '100%', marginBottom: 12, fontSize: 13 }}
            onClick={() => void handleBatchCache()}
          >
            <Download size={15} color="#64b5ff" /> 一键离线缓存本歌单（最多前 10 首）
          </button>
        )}

        {data.loading ? (
          <div className="empty-state">
            <Loader2 size={24} className="spin" />
            <p>正在加载歌单曲目...</p>
          </div>
        ) : data.tracks.length === 0 ? (
          <div className="empty-state">
            <p>该歌单暂无歌曲。</p>
          </div>
        ) : (
          <div className="track-list">
            {data.tracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                listContext={data.tracks}
                showRank={Boolean(track.rank)}
                onMore={onMoreTrack}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
