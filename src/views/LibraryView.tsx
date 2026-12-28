import React, { useMemo, useRef, useState } from 'react';
import {
  Cloud,
  FileJson,
  FolderUp,
  HardDrive,
  Heart,
  ListMusic,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import type { ServerPlaylist, Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { fetchServerPlaylistTracks } from '../services/musicServer';
import { formatBytes } from '../services/offlineStore';
import { TrackRow } from '../components/TrackRow';
import type { PlaylistSheetData } from '../components/PlaylistSheet';

interface LibraryViewProps {
  onOpenPlaylist: (data: PlaylistSheetData) => void;
  onGoToSettings: () => void;
  onMoreTrack: (track: Track) => void;
}

type LibSegment = 'server' | 'favorites' | 'offline' | 'playlists';

export const LibraryView: React.FC<LibraryViewProps> = ({
  onOpenPlaylist,
  onGoToSettings,
  onMoreTrack,
}) => {
  const {
    serverConfig,
    serverStatus,
    serverTracks,
    cloudConfig,
    cloudStatus,
    cloudTracks,
    syncCloudLibrary,
    pcTracks,
    pcMusicDir,
    refreshPcLibrary,
    serverPlaylists,
    syncServerLibrary,
    allKnownTracks,
    favoriteIds,
    offlineItems,
    removeOfflineTrack,
    importLocalFiles,
    userPlaylists,
    createUserPlaylist,
    deleteUserPlaylist,
    importListen1Json,
    hasFullSource,
    playQueue,
    showToast,
  } = useMusic();

  const [segment, setSegment] = useState<LibSegment>('server');
  const [serverFilter, setServerFilter] = useState('');
  const [cloudFilter, setCloudFilter] = useState('');
  const [newPlName, setNewPlName] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [scanningPc, setScanningPc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listen1InputRef = useRef<HTMLInputElement | null>(null);

  const handleListen1File = async (file: File) => {
    try {
      const text = await file.text();
      importListen1Json(text);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入 Listen 1 备份失败');
    }
  };

  const handleScanPc = async () => {
    setScanningPc(true);
    try {
      const count = await refreshPcLibrary();
      showToast(
        count > 0
          ? `已扫描电脑曲库，共找到 ${count} 首完整版歌曲`
          : '电脑 music 目录暂未检测到音频文件，请先放入 MP3/FLAC/M4A',
      );
    } finally {
      setScanningPc(false);
    }
  };

  const favoriteTracks = useMemo(
    () => allKnownTracks.filter((t) => favoriteIds.has(t.id)),
    [allKnownTracks, favoriteIds],
  );

  const filteredCloudTracks = useMemo(() => {
    const q = cloudFilter.trim().toLowerCase();
    if (!q) return cloudTracks;
    return cloudTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q),
    );
  }, [cloudTracks, cloudFilter]);

  const filteredServerTracks = useMemo(() => {
    const q = serverFilter.trim().toLowerCase();
    if (!q) return serverTracks;
    return serverTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q),
    );
  }, [serverTracks, serverFilter]);

  const offlineTracks = useMemo(() => {
    return offlineItems.map((meta) => {
      const existing = allKnownTracks.find((t) => t.id === meta.id);
      if (existing) return existing;
      return {
        id: meta.id,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        year: meta.year,
        genres: ['流行金曲'],
        duration: meta.duration || undefined,
        palette: ['#0f766e', '#38bdf8', '#0c1926'] as [string, string, string],
        source: meta.isLocalImport ? ('local' as const) : ('curated' as const),
        offlineCached: true,
      };
    });
  }, [offlineItems, allKnownTracks]);

  const totalOfflineBytes = useMemo(
    () => offlineItems.reduce((acc, item) => acc + (item.size || 0), 0),
    [offlineItems],
  );

  const openServerPlaylist = async (pl: ServerPlaylist) => {
    onOpenPlaylist({
      title: pl.name,
      subtitle: `${pl.serverType === 'jellyfin' ? 'Jellyfin' : 'Navidrome'} 私有歌单`,
      gradient: ['#0f766e', '#1e3a8a'],
      tracks: [],
      loading: true,
    });
    try {
      const tracks = await fetchServerPlaylistTracks(serverConfig, pl.id);
      onOpenPlaylist({
        title: pl.name,
        subtitle: `${pl.serverType === 'jellyfin' ? 'Jellyfin' : 'Navidrome'} 私有歌单`,
        gradient: ['#0f766e', '#1e3a8a'],
        tracks,
        loading: false,
      });
    } catch {
      showToast('读取服务器歌单曲目失败');
    }
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await syncServerLibrary();
      showToast('私有曲库已刷新并重新匹配 Top 80');
    } catch {
      showToast('刷新失败，请检查服务器网络');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">我的曲库</h1>
          <p className="page-subtitle">私有服务器曲库 · 离线缓存 · 本地导入</p>
        </div>
      </header>

      <div className="segmented">
        <button
          className={`segmented-btn ${segment === 'server' ? 'active' : ''}`}
          onClick={() => setSegment('server')}
        >
          完整库 ({cloudTracks.length + serverTracks.length + pcTracks.length})
        </button>
        <button
          className={`segmented-btn ${segment === 'favorites' ? 'active' : ''}`}
          onClick={() => setSegment('favorites')}
        >
          收藏 ({favoriteTracks.length})
        </button>
        <button
          className={`segmented-btn ${segment === 'offline' ? 'active' : ''}`}
          onClick={() => setSegment('offline')}
        >
          离线 ({offlineItems.length})
        </button>
        <button
          className={`segmented-btn ${segment === 'playlists' ? 'active' : ''}`}
          onClick={() => setSegment('playlists')}
        >
          歌单 ({userPlaylists.length})
        </button>
      </div>

      {/* Cloud 24/7 Library, Private Music Server & Windows PC Local Full Library Tab */}
      {segment === 'server' && (
        <div>
          {/* Cloud 24/7 Static Library Card (works without PC) */}
          {cloudTracks.length > 0 ? (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  marginBottom: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Cloud size={16} color="#64b5ff" />
                    <span>
                      {cloudStatus.libraryName || '云端 24 小时曲库'} ({cloudTracks.length} 首)
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--text-tertiary)',
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    {cloudStatus.audioProfile ? `${cloudStatus.audioProfile} · ` : ''}
                    无需开电脑 · 5G/Wi-Fi 随时播放
                  </div>
                </div>
                <button
                  className="btn-secondary"
                  style={{ flex: '0 0 auto', padding: '0 12px', height: 34, fontSize: 12.5 }}
                  disabled={syncingCloud || !cloudConfig.baseUrl}
                  onClick={async () => {
                    setSyncingCloud(true);
                    try {
                      await syncCloudLibrary();
                      showToast('云端曲库已刷新');
                    } catch {
                      showToast('刷新云端曲库失败，当前使用本地缓存目录');
                    } finally {
                      setSyncingCloud(false);
                    }
                  }}
                >
                  <RefreshCw size={14} className={syncingCloud ? 'spin' : ''} /> 刷新
                </button>
              </div>

              <div className="btn-row" style={{ marginTop: 10, marginBottom: 10 }}>
                <button
                  className="btn-primary"
                  onClick={() => playQueue(filteredCloudTracks, 0, false)}
                >
                  <Play size={16} fill="currentColor" /> 播放云端曲库 ({filteredCloudTracks.length})
                </button>
              </div>

              <input
                className="field-input"
                style={{ marginBottom: 10 }}
                placeholder="筛选云端歌曲、歌手或专辑..."
                value={cloudFilter}
                onChange={(e) => setCloudFilter(e.target.value)}
              />

              <div className="track-list">
                {filteredCloudTracks.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={filteredCloudTracks}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="card" style={{ borderColor: 'rgba(100,181,255,0.28)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Cloud size={18} color="#64b5ff" />
                <strong style={{ fontSize: 15 }}>不开电脑也能听：接入云端 24 小时曲库</strong>
              </div>
              <p
                style={{
                  margin: '0 0 12px',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.55,
                }}
              >
                把电脑生成的 <code>cloud-bundle</code> 上传到免费 Cloudflare R2 或阿里云 OSS / 腾讯云 COS 后，在「服务」页填入曲库网址即可随时 5G 听歌。
              </p>
              <button
                className="btn-primary"
                style={{ width: '100%' }}
                onClick={onGoToSettings}
              >
                前往绑定云端曲库网址
              </button>
            </div>
          )}

          {/* Built-in Windows PC Local Music Folder Card (only shown when PC tracks exist or cloud not connected) */}
          {(pcTracks.length > 0 || cloudTracks.length === 0) && (
            <div className="card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  电脑本机完整曲库 ({pcTracks.length} 首)
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-tertiary)',
                    marginTop: 2,
                    wordBreak: 'break-all',
                  }}
                >
                  目录：{pcMusicDir || '项目目录下 music 文件夹'}
                </div>
              </div>
              <button
                className="btn-secondary"
                style={{ flex: '0 0 auto', padding: '0 12px', height: 34, fontSize: 12.5 }}
                disabled={scanningPc}
                onClick={() => void handleScanPc()}
              >
                <RefreshCw size={14} className={scanningPc ? 'spin' : ''} /> 刷新扫描
              </button>
            </div>

            {pcTracks.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                把你电脑里的完整版 MP3 / FLAC / M4A 歌曲拖进上方 <code>music</code> 文件夹，点击「刷新扫描」即可在热点 iPhone 上直接流式播放完整版，并自动点亮华语 Top 80！
              </p>
            ) : (
              <>
                <div className="btn-row" style={{ marginTop: 10, marginBottom: 10 }}>
                  <button
                    className="btn-primary"
                    onClick={() => playQueue(pcTracks, 0, false)}
                  >
                    <Play size={16} fill="currentColor" /> 播放电脑完整曲库
                  </button>
                </div>
                <div className="track-list">
                  {pcTracks.map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      listContext={pcTracks}
                      onMore={onMoreTrack}
                    />
                  ))}
                </div>
              </>
            )}
            </div>
          )}

          {serverStatus.state !== 'connected' ? (
            <div className="card" style={{ textAlign: 'center', padding: 22 }}>
              <Server size={32} color="#6ee78e" style={{ marginBottom: 8 }} />
              <h3 style={{ margin: '0 0 8px', fontSize: 17 }}>
                或对接 Navidrome / Jellyfin 私有音乐服
              </h3>
              <p
                style={{
                  margin: '0 0 16px',
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.55,
                }}
              >
                如果你已搭建 Navidrome、Subsonic 或 Jellyfin，连接后可在此浏览全部服务器歌单与无损曲库。
              </p>
              <button
                className="btn-secondary"
                style={{ width: '100%' }}
                onClick={onGoToSettings}
              >
                前往配置私有服务器
              </button>
            </div>
          ) : (
            <>
              <div
                className="card"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>
                    {serverStatus.serverName} ({serverStatus.serverVersion})
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'var(--text-secondary)',
                      marginTop: 3,
                    }}
                  >
                    已同步 {serverTracks.length} 首曲目 · 自动点亮{' '}
                    <strong style={{ color: '#6ee78e' }}>
                      {serverStatus.matchedTopCount ?? 0}/80
                    </strong>{' '}
                    首华语 Top
                  </div>
                </div>
                <button
                  className="btn-secondary"
                  style={{ flex: '0 0 auto', padding: '0 12px', height: 36, fontSize: 12.5 }}
                  disabled={syncing}
                  onClick={() => void handleManualSync()}
                >
                  <RefreshCw size={14} className={syncing ? 'spin' : ''} /> 刷新
                </button>
              </div>

              {serverPlaylists.length > 0 && (
                <section className="section-block">
                  <div className="section-head">
                    <h2 className="section-title">服务器歌单</h2>
                  </div>
                  <div className="grid-2">
                    {serverPlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        className="server-pl-card"
                        onClick={() => void openServerPlaylist(pl)}
                      >
                        <div
                          style={{
                            width: '100%',
                            aspectRatio: '1 / 1',
                            borderRadius: 11,
                            overflow: 'hidden',
                            background:
                              'linear-gradient(135deg, #1d4e89, #312e81)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {pl.coverUrl ? (
                            <img
                              src={pl.coverUrl}
                              alt={pl.name}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                              }}
                              loading="lazy"
                            />
                          ) : (
                            <ListMusic size={34} color="rgba(255,255,255,0.6)" />
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {pl.name}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {pl.songCount} 首歌曲
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section className="section-block">
                <div className="section-head">
                  <h2 className="section-title">服务器全部曲目</h2>
                  {filteredServerTracks.length > 0 && (
                    <button
                      className="section-action"
                      onClick={() => playQueue(filteredServerTracks, 0, false)}
                    >
                      播放全部
                    </button>
                  )}
                </div>

                <input
                  className="field-input"
                  style={{ marginBottom: 12 }}
                  placeholder="在私有曲库中筛选歌名、歌手或专辑..."
                  value={serverFilter}
                  onChange={(e) => setServerFilter(e.target.value)}
                />

                <div className="track-list">
                  {filteredServerTracks.slice(0, 120).map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      listContext={filteredServerTracks}
                      onMore={onMoreTrack}
                    />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* Favorites Tab */}
      {segment === 'favorites' && (
        <div>
          {favoriteTracks.length === 0 ? (
            <div className="empty-state">
              <Heart size={34} opacity={0.45} />
              <p>还没有红心收藏歌曲，点击任意歌曲右侧的爱心即可收藏。</p>
            </div>
          ) : (
            <>
              <div className="btn-row">
                <button
                  className="btn-primary"
                  onClick={() => playQueue(favoriteTracks, 0, false)}
                >
                  <Play size={16} fill="currentColor" /> 播放收藏 ({favoriteTracks.length})
                </button>
              </div>
              <div className="track-list">
                {favoriteTracks.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    listContext={favoriteTracks}
                    onMore={onMoreTrack}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Offline & Local Import Tab */}
      {segment === 'offline' && (
        <div>
          <div className="card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <HardDrive size={18} color="#64b5ff" />
                <span style={{ fontWeight: 700 }}>本机离线曲库</span>
              </div>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {offlineItems.length} 首 · 已占 {formatBytes(totalOfflineBytes)}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.m4a,.flac,.wav,.aac,.ogg"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files) {
                  void importLocalFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            <button
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <FolderUp size={17} /> 从 iPhone 文件 / 电脑导入音频 (MP3 / FLAC / M4A)
            </button>
            <p
              style={{
                margin: '10px 0 0',
                fontSize: 12,
                color: 'var(--text-tertiary)',
                lineHeight: 1.45,
              }}
            >
              导入的文件及从私有服务器点击「离线缓存」的歌曲均存储在手机本地 IndexedDB 中，地铁、飞机等无网络环境下也可离线播放。
            </p>
          </div>

          {offlineTracks.length === 0 ? (
            <div className="empty-state">
              <p>暂无离线缓存或本地导入音频。</p>
            </div>
          ) : (
            <>
              <div className="btn-row">
                <button
                  className="btn-secondary"
                  onClick={() => playQueue(offlineTracks, 0, false)}
                >
                  <Play size={16} fill="currentColor" /> 全部离线播放
                </button>
              </div>
              <div className="track-list">
                {offlineTracks.map((track) => {
                  const meta = offlineItems.find((i) => i.id === track.id);
                  return (
                    <div
                      key={track.id}
                      style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <TrackRow
                          track={track}
                          listContext={offlineTracks}
                          onMore={onMoreTrack}
                        />
                      </div>
                      <button
                        className="icon-btn"
                        title={`删除 (${meta ? formatBytes(meta.size) : ''})`}
                        aria-label="删除离线文件"
                        onClick={() => void removeOfflineTrack(track.id)}
                      >
                        <Trash2 size={16} color="#ff6b6b" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Custom User Playlists & Listen 1 JSON Import Tab */}
      {segment === 'playlists' && (
        <div>
          <div className="card">
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                className="field-input"
                placeholder="输入新歌单名称（如：深夜开车华语）..."
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
              />
              <button
                className="btn-primary"
                style={{ flex: '0 0 88px' }}
                onClick={() => {
                  if (!newPlName.trim()) return;
                  createUserPlaylist(newPlName);
                  setNewPlName('');
                }}
              >
                <Plus size={16} /> 新建
              </button>
            </div>

            <input
              ref={listen1InputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleListen1File(file);
                  e.target.value = '';
                }
              }}
            />

            <button
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={() => listen1InputRef.current?.click()}
            >
              <FileJson size={17} color="#64b5ff" /> 导入 Listen 1 备份歌单 (.json)
            </button>
            <p
              style={{
                margin: '8px 0 0',
                fontSize: 12,
                color: 'var(--text-tertiary)',
                lineHeight: 1.5,
              }}
            >
              在 Listen 1 设置中选择「备份歌单到文件」导出 JSON 后直接在此导入，自动解析自建与收藏歌单，并与你的电脑曲库 / 私有服务器完整版智能匹配。
            </p>
          </div>

          {userPlaylists.length === 0 ? (
            <div className="empty-state">
              <ListMusic size={34} opacity={0.45} />
              <p>还没有自建或导入的歌单，可在上方新建或导入 Listen 1 JSON 备份。</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {userPlaylists.map((pl) => {
                const tracks = pl.trackIds
                  .map((id) => allKnownTracks.find((t) => t.id === id))
                  .filter((t): t is Track => Boolean(t));
                const playableFull = tracks.filter(hasFullSource).length;
                return (
                  <div
                    key={pl.id}
                    className="card"
                    style={{
                      marginBottom: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{ flex: 1, cursor: 'pointer' }}
                      onClick={() =>
                        onOpenPlaylist({
                          title: pl.name,
                          subtitle: `共 ${tracks.length} 首 · 已匹配完整版 ${playableFull} 首`,
                          gradient: ['#be185d', '#312e81'],
                          tracks,
                        })
                      }
                    >
                      <div style={{ fontSize: 16, fontWeight: 700 }}>{pl.name}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                        {tracks.length} 首歌曲
                        {playableFull > 0 ? ` · ${playableFull} 首可播完整版` : ''}
                      </div>
                    </div>

                    <button
                      className="icon-btn"
                      aria-label="播放歌单"
                      onClick={() => playQueue(tracks, 0, false)}
                    >
                      <Play size={18} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="删除歌单"
                      onClick={() => deleteUserPlaylist(pl.id)}
                    >
                      <Trash2 size={16} color="#ff6b6b" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
