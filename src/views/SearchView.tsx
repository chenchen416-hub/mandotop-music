import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Search as SearchIcon, X } from 'lucide-react';
import type { Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { searchServerTracks } from '../services/musicServer';
import { searchITunesMandopop } from '../services/itunes';
import { toSimplifiedBasic } from '../utils/matcher';
import { TrackRow } from '../components/TrackRow';

interface SearchViewProps {
  onMoreTrack: (track: Track) => void;
}

const HOT_KEYWORDS = [
  '周杰伦',
  '林俊杰',
  '陈奕迅',
  '邓紫棋',
  '青花瓷',
  '孤勇者',
  '告五人',
  '方大同',
  '单依纯',
  '五月天',
  '周深',
  '毛不易',
];

export const SearchView: React.FC<SearchViewProps> = ({ onMoreTrack }) => {
  const { topTracks, pcTracks, localTracks, serverConfig, fullOnlyMode } = useMusic();
  const [query, setQuery] = useState('');
  const [remoteServerResults, setRemoteServerResults] = useState<Track[]>([]);
  const [itunesResults, setItunesResults] = useState<Track[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const normalizedQuery = toSimplifiedBasic(query.trim().toLowerCase());

  const pcMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return pcTracks.filter((t) =>
      toSimplifiedBasic(`${t.title} ${t.artist} ${t.album}`.toLowerCase()).includes(
        normalizedQuery,
      ),
    );
  }, [pcTracks, normalizedQuery]);

  const topMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return topTracks.filter((t) => {
      const hay = toSimplifiedBasic(
        `${t.title} ${t.artist} ${t.album} ${t.year} ${t.genres.join(' ')}`.toLowerCase(),
      );
      return hay.includes(normalizedQuery);
    });
  }, [topTracks, normalizedQuery]);

  const localMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return localTracks.filter((t) =>
      toSimplifiedBasic(`${t.title} ${t.artist}`.toLowerCase()).includes(
        normalizedQuery,
      ),
    );
  }, [localTracks, normalizedQuery]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteServerResults([]);
      setItunesResults([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingRemote(true);
      try {
        const [srv, itunes] = await Promise.all([
          serverConfig.enabled
            ? searchServerTracks(serverConfig, trimmed).catch(() => [])
            : Promise.resolve([]),
          fullOnlyMode
            ? Promise.resolve([])
            : searchITunesMandopop(trimmed).catch(() => []),
        ]);
        if (!cancelled) {
          setRemoteServerResults(srv);
          setItunesResults(itunes);
        }
      } finally {
        if (!cancelled) setSearchingRemote(false);
      }
    }, 360);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, serverConfig, fullOnlyMode]);

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">搜索</h1>
          <p className="page-subtitle">同时检索私有曲库、华语 Top 80 与 Apple 曲库</p>
        </div>
      </header>

      <div className="search-bar">
        <SearchIcon size={18} color="rgba(255,255,255,0.55)" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索歌名、歌手、专辑或年份（如 2008）..."
          autoComplete="off"
        />
        {query && (
          <button
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            aria-label="清空"
            onClick={() => setQuery('')}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {!query.trim() ? (
        <section className="section-block">
          <div className="section-head">
            <h2 className="section-title">华语二十年热搜</h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {HOT_KEYWORDS.map((kw) => (
              <button
                key={kw}
                className="chip"
                onClick={() => setQuery(kw)}
              >
                {kw}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div>
          {searchingRemote && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                marginBottom: 12,
              }}
            >
              <Loader2 size={15} className="spin" /> 正在联合检索曲库...
            </div>
          )}

          {remoteServerResults.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2 className="section-title">
                  私有音乐库结果 ({remoteServerResults.length})
                </h2>
              </div>
              <div className="track-list">
                {remoteServerResults.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={remoteServerResults}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {pcMatches.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2 className="section-title">
                  电脑本机完整曲库 ({pcMatches.length})
                </h2>
              </div>
              <div className="track-list">
                {pcMatches.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={pcMatches}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {topMatches.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2 className="section-title">
                  华语 20 年 Top 80 命中 ({topMatches.length})
                </h2>
              </div>
              <div className="track-list">
                {topMatches.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={topMatches}
                    showRank
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {localMatches.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2 className="section-title">本地导入曲目 ({localMatches.length})</h2>
              </div>
              <div className="track-list">
                {localMatches.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={localMatches}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {itunesResults.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2 className="section-title">
                  Apple 官方华语曲库试听 ({itunesResults.length})
                </h2>
              </div>
              <div className="track-list">
                {itunesResults.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={itunesResults}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {!searchingRemote &&
            remoteServerResults.length === 0 &&
            pcMatches.length === 0 &&
            topMatches.length === 0 &&
            localMatches.length === 0 &&
            itunesResults.length === 0 && (
              <div className="empty-state">
                <p>未找到与“{query}”相关的歌曲，试试换个关键词。</p>
              </div>
            )}
        </div>
      )}
    </div>
  );
};
