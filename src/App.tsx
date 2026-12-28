import React, { useState } from 'react';
import {
  Compass,
  Flame,
  Library,
  Search,
  Settings2,
} from 'lucide-react';
import type { Track } from './types/music';
import { MusicProvider, useMusic } from './context/MusicContext';
import { DiscoverView } from './views/DiscoverView';
import { ChartsView } from './views/ChartsView';
import { LibraryView } from './views/LibraryView';
import { SearchView } from './views/SearchView';
import { ServerSettingsView } from './views/ServerSettingsView';
import { MiniPlayer } from './components/MiniPlayer';
import { FullPlayer } from './components/FullPlayer';
import {
  PlaylistSheet,
  type PlaylistSheetData,
} from './components/PlaylistSheet';
import { TrackActionSheet } from './components/TrackActionSheet';

type TabId = 'discover' | 'charts' | 'library' | 'search' | 'settings';

const AppInner: React.FC = () => {
  const { toast } = useMusic();
  const [activeTab, setActiveTab] = useState<TabId>('discover');
  const [playlistSheet, setPlaylistSheet] = useState<PlaylistSheetData | null>(
    null,
  );
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  return (
    <div className="app-shell">
      {toast && <div className="toast-banner">{toast}</div>}

      <main className="app-main">
        {activeTab === 'discover' && (
          <DiscoverView
            onOpenPlaylist={setPlaylistSheet}
            onGoToCharts={() => setActiveTab('charts')}
            onGoToSettings={() => setActiveTab('settings')}
            onMoreTrack={setActionTrack}
          />
        )}

        {activeTab === 'charts' && <ChartsView onMoreTrack={setActionTrack} />}

        {activeTab === 'library' && (
          <LibraryView
            onOpenPlaylist={setPlaylistSheet}
            onGoToSettings={() => setActiveTab('settings')}
            onMoreTrack={setActionTrack}
          />
        )}

        {activeTab === 'search' && <SearchView onMoreTrack={setActionTrack} />}

        {activeTab === 'settings' && <ServerSettingsView />}
      </main>

      <MiniPlayer />

      <nav className="ios-tabbar" aria-label="主导航">
        <div className="ios-tabbar-inner">
          <button
            className={`tab-btn ${activeTab === 'discover' ? 'active' : ''}`}
            onClick={() => setActiveTab('discover')}
          >
            <Compass size={22} />
            <span>精选</span>
          </button>

          <button
            className={`tab-btn ${activeTab === 'charts' ? 'active' : ''}`}
            onClick={() => setActiveTab('charts')}
          >
            <Flame size={22} />
            <span>Top 80</span>
          </button>

          <button
            className={`tab-btn ${activeTab === 'library' ? 'active' : ''}`}
            onClick={() => setActiveTab('library')}
          >
            <Library size={22} />
            <span>曲库</span>
          </button>

          <button
            className={`tab-btn ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            <Search size={22} />
            <span>搜索</span>
          </button>

          <button
            className={`tab-btn ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings2 size={22} />
            <span>服务</span>
          </button>
        </div>
      </nav>

      <FullPlayer onOpenServerSettings={() => setActiveTab('settings')} />

      <PlaylistSheet
        data={playlistSheet}
        onClose={() => setPlaylistSheet(null)}
        onMoreTrack={setActionTrack}
      />

      <TrackActionSheet
        track={actionTrack}
        onClose={() => setActionTrack(null)}
      />
    </div>
  );
};

export const App: React.FC = () => (
  <MusicProvider>
    <AppInner />
  </MusicProvider>
);

export default App;
