import React, { useEffect, useMemo, useState } from 'react';
import { Play, Shuffle } from 'lucide-react';
import { ALL_ERAS, ALL_GENRES } from '../data/mandopopTop';
import type { EraId, GenreTag, Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { TrackRow } from '../components/TrackRow';

interface ChartsViewProps {
  onMoreTrack: (track: Track) => void;
}

export const ChartsView: React.FC<ChartsViewProps> = ({ onMoreTrack }) => {
  const {
    topTracks,
    playQueue,
    requestArtworkForTracks,
    hasFullSource,
    offlineIds,
  } = useMusic();

  const [selectedEra, setSelectedEra] = useState<EraId | 'all'>('all');
  const [selectedGenre, setSelectedGenre] = useState<GenreTag | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'server' | 'offline'>(
    'all',
  );

  const filtered = useMemo(() => {
    return topTracks.filter((t) => {
      if (selectedEra !== 'all' && t.era !== selectedEra) return false;
      if (selectedGenre !== 'all' && !t.genres.includes(selectedGenre)) return false;
      if (sourceFilter === 'server' && !hasFullSource(t)) {
        return false;
      }
      if (sourceFilter === 'offline' && !offlineIds.has(t.id)) {
        return false;
      }
      return true;
    });
  }, [topTracks, selectedEra, selectedGenre, sourceFilter, hasFullSource, offlineIds]);

  useEffect(() => {
    requestArtworkForTracks(filtered.slice(0, 32));
  }, [filtered, requestArtworkForTracks]);

  const matchedCount = useMemo(
    () => topTracks.filter(hasFullSource).length,
    [topTracks, hasFullSource],
  );

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">华语 Top 80 榜</h1>
          <p className="page-subtitle">
            2006–2026 华语乐坛巅峰编年 · 共筛选 {filtered.length} 首
            {matchedCount > 0 ? ` · 私有库已匹配 ${matchedCount} 首` : ''}
          </p>
        </div>
      </header>

      {/* Era Filter */}
      <div className="chip-row">
        <button
          className={`chip ${selectedEra === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedEra('all')}
        >
          全部 20 年
        </button>
        {ALL_ERAS.map((e) => (
          <button
            key={e.id}
            className={`chip ${selectedEra === e.id ? 'active' : ''}`}
            onClick={() => setSelectedEra(e.id)}
          >
            {e.label}
          </button>
        ))}
      </div>

      {/* Genre Filter */}
      <div className="chip-row">
        <button
          className={`chip ${selectedGenre === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedGenre('all')}
        >
          全部曲风
        </button>
        {ALL_GENRES.map((g) => (
          <button
            key={g}
            className={`chip ${selectedGenre === g ? 'active' : ''}`}
            onClick={() => setSelectedGenre(g)}
          >
            {g}
          </button>
        ))}
      </div>

      {/* Source quick filter */}
      <div className="chip-row" style={{ marginBottom: 14 }}>
        <button
          className={`chip ${sourceFilter === 'all' ? 'active' : ''}`}
          onClick={() => setSourceFilter('all')}
        >
          全部音源
        </button>
        <button
          className={`chip ${sourceFilter === 'server' ? 'active' : ''}`}
          onClick={() => setSourceFilter('server')}
        >
          可播完整版 ({matchedCount})
        </button>
        <button
          className={`chip ${sourceFilter === 'offline' ? 'active' : ''}`}
          onClick={() => setSourceFilter('offline')}
        >
          已离线缓存 ({offlineIds.size})
        </button>
      </div>

      <div className="btn-row">
        <button
          className="btn-primary"
          disabled={filtered.length === 0}
          onClick={() => playQueue(filtered, 0, false)}
        >
          <Play size={16} fill="currentColor" /> 播放当前列表
        </button>
        <button
          className="btn-secondary"
          disabled={filtered.length === 0}
          onClick={() => playQueue(filtered, 0, true)}
        >
          <Shuffle size={16} /> 随机播放
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <p>当前筛选条件下暂无歌曲，尝试切换年代或音源筛选条件。</p>
        </div>
      ) : (
        <div className="track-list">
          {filtered.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              listContext={filtered}
              showRank
              onMore={onMoreTrack}
            />
          ))}
        </div>
      )}
    </div>
  );
};
