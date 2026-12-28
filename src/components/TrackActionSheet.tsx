import React, { useState } from 'react';
import {
  Download,
  ExternalLink,
  Heart,
  ListPlus,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Track } from '../types/music';
import { useMusic } from '../context/MusicContext';
import { Artwork } from './Artwork';

interface TrackActionSheetProps {
  track: Track | null;
  onClose: () => void;
}

export const TrackActionSheet: React.FC<TrackActionSheetProps> = ({
  track,
  onClose,
}) => {
  const {
    favoriteIds,
    toggleFavorite,
    addToNextInQueue,
    userPlaylists,
    createUserPlaylist,
    addTrackToUserPlaylist,
    serverConfig,
    offlineIds,
    cacheTrackOffline,
    removeOfflineTrack,
  } = useMusic();

  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);

  if (!track) return null;

  const isLoved = favoriteIds.has(track.id);
  const isOffline = offlineIds.has(track.id);
  const canOfflineCache = Boolean(
    track.cloudStreamUrl ||
      track.pcTrackId ||
      (track.serverTrackId && serverConfig.enabled),
  );
  const searchQuery = encodeURIComponent(`${track.title} ${track.artist}`);

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drag-pill" />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 14,
            paddingBottom: 14,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <Artwork track={track} size={56} radius={12} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{track.title}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
              {track.artist} · {track.album} ({track.year})
            </div>
            {track.note && (
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-tertiary)',
                  marginTop: 5,
                  lineHeight: 1.4,
                }}
              >
                {track.note}
              </div>
            )}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button
            className="btn-secondary"
            style={{ justifyContent: 'flex-start', padding: '0 14px' }}
            onClick={() => {
              addToNextInQueue(track);
              onClose();
            }}
          >
            <Play size={17} /> 下一首播放
          </button>

          <button
            className="btn-secondary"
            style={{ justifyContent: 'flex-start', padding: '0 14px' }}
            onClick={() => {
              toggleFavorite(track.id);
              onClose();
            }}
          >
            <Heart
              size={17}
              color={isLoved ? '#fa2d48' : undefined}
              fill={isLoved ? '#fa2d48' : 'none'}
            />
            {isLoved ? '取消收藏' : '加入红心收藏'}
          </button>

          <button
            className="btn-secondary"
            style={{ justifyContent: 'flex-start', padding: '0 14px' }}
            onClick={() => setShowPlaylistPicker((v) => !v)}
          >
            <ListPlus size={17} /> 添加到自建歌单
          </button>

          {showPlaylistPicker && (
            <div className="card" style={{ marginTop: 4, marginBottom: 4 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <input
                  className="field-input"
                  style={{ height: 38 }}
                  placeholder="新建歌单名称..."
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                />
                <button
                  className="btn-primary"
                  style={{ flex: '0 0 80px', height: 38, fontSize: 13 }}
                  onClick={() => {
                    if (!newPlaylistName.trim()) return;
                    createUserPlaylist(newPlaylistName);
                    setNewPlaylistName('');
                  }}
                >
                  <Plus size={15} /> 创建
                </button>
              </div>
              {userPlaylists.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-tertiary)' }}>
                  暂无自建歌单，请在上方输入名称创建。
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {userPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      className="btn-secondary"
                      style={{
                        justifyContent: 'space-between',
                        padding: '0 12px',
                        height: 38,
                        fontSize: 13.5,
                      }}
                      onClick={() => {
                        addTrackToUserPlaylist(pl.id, track.id);
                        onClose();
                      }}
                    >
                      <span>{pl.name}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                        {pl.trackIds.length} 首
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {canOfflineCache && !isOffline && (
            <button
              className="btn-secondary"
              style={{ justifyContent: 'flex-start', padding: '0 14px' }}
              onClick={() => {
                void cacheTrackOffline(track);
                onClose();
              }}
            >
              <Download size={17} color="#64b5ff" /> 离线缓存到本机（无网可听）
            </button>
          )}

          {isOffline && (
            <button
              className="btn-secondary"
              style={{
                justifyContent: 'flex-start',
                padding: '0 14px',
                color: '#ff6b6b',
              }}
              onClick={() => {
                void removeOfflineTrack(track.id);
                onClose();
              }}
            >
              <Trash2 size={17} /> 删除本机离线缓存
            </button>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              marginTop: 6,
            }}
          >
            <a
              className="btn-secondary"
              style={{ fontSize: 13 }}
              href={
                track.appleMusicUrl ||
                `https://music.apple.com/cn/search?term=${searchQuery}`
              }
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} /> Apple Music
            </a>
            <a
              className="btn-secondary"
              style={{ fontSize: 13 }}
              href={`https://music.163.com/#/search/m/?s=${searchQuery}`}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} /> 网易云音乐
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
