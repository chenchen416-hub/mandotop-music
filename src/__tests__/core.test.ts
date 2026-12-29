import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { md5 } from '../utils/md5';
import { findActiveLyricIndex, parseLrc } from '../utils/lyrics';
import { matchTopTracksWithServer, normalizeMatchKey } from '../utils/matcher';
import { MANDOPOP_TOP_TRACKS } from '../data/mandopopTop';
import {
  buildSubsonicUrl,
  getStreamUrl,
  wrapWithProxy,
} from '../services/musicServer';
import { parseAudioFileName } from '../services/offlineStore';
import {
  normalizeCloudBaseUrl,
  parseCloudManifest,
  requiresBlobAudioFetch,
  resolveCloudAssetUrl,
} from '../services/cloudLibrary';
import { parseListen1Backup } from '../utils/listen1Import';
import type { ServerConfig, Track } from '../types/music';

describe('MD5 RFC 1321 implementation', () => {
  it('matches standard RFC 1321 test vectors', () => {
    assert.equal(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.equal(md5('a'), '0cc175b9c0f1b6a831c399e269772661');
    assert.equal(md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(md5('message digest'), 'f96b697d7cb7938d525a2f31aaf161d0');
    assert.equal(md5('sesamec19b2d'), '26719a1196d2a940705a59634eb18eab');
  });
});

describe('Mandopop Top 80 Catalog integrity', () => {
  it('contains 80 curated tracks covering 2006 through 2025', () => {
    assert.equal(MANDOPOP_TOP_TRACKS.length, 80);
    const years = new Set(MANDOPOP_TOP_TRACKS.map((t) => t.year));
    for (let y = 2006; y <= 2025; y++) {
      assert.equal(years.has(y), true, `Missing year ${y}`);
    }
    const ids = new Set(MANDOPOP_TOP_TRACKS.map((t) => t.id));
    assert.equal(ids.size, 80);
  });
});

describe('Traditional/Simplified Smart Server Matching', () => {
  it('matches Traditional Chinese server tags and prefers FLAC studio version over karaoke', () => {
    const serverTracks: Track[] = [
      {
        id: 'subsonic-1',
        title: '青花瓷 (伴奏)',
        artist: '周杰倫',
        album: '我很忙',
        year: 2007,
        genres: ['流行金曲'],
        palette: ['#000', '#111', '#222'],
        source: 'subsonic',
        serverTrackId: 's1',
        serverType: 'subsonic',
        serverFormat: 'MP3',
      },
      {
        id: 'subsonic-2',
        title: '青花瓷',
        artist: '周杰倫',
        album: '我很忙',
        year: 2007,
        genres: ['流行金曲'],
        palette: ['#000', '#111', '#222'],
        source: 'subsonic',
        serverTrackId: 's2',
        serverType: 'subsonic',
        serverFormat: 'FLAC',
      },
      {
        id: 'subsonic-3',
        title: '愛情轉移 (Remastered)',
        artist: '陳奕迅',
        album: '認了吧',
        year: 2007,
        genres: ['流行金曲'],
        palette: ['#000', '#111', '#222'],
        source: 'subsonic',
        serverTrackId: 's3',
        serverType: 'subsonic',
        serverFormat: 'FLAC',
      },
      {
        id: 'pc-abc123',
        title: '稻香',
        artist: '周杰伦',
        album: '魔杰座',
        year: 2008,
        genres: ['流行金曲'],
        palette: ['#000', '#111', '#222'],
        source: 'pc',
        pcTrackId: 'pc-abc123',
        serverFormat: 'FLAC',
        hasLyrics: true,
      },
    ];

    const { mergedTopTracks, matchedCount } = matchTopTracksWithServer(
      MANDOPOP_TOP_TRACKS,
      serverTracks,
    );
    assert.equal(matchedCount, 3);
    const qhc = mergedTopTracks.find((t) => t.title === '青花瓷');
    assert.equal(qhc?.serverTrackId, 's2');
    assert.equal(qhc?.serverFormat, 'FLAC');
    const aqzy = mergedTopTracks.find((t) => t.title === '爱情转移');
    assert.equal(aqzy?.serverTrackId, 's3');
    const dx = mergedTopTracks.find((t) => t.title === '稻香');
    assert.equal(dx?.pcTrackId, 'pc-abc123');
    assert.equal(dx?.hasLyrics, true);
    assert.equal(normalizeMatchKey('G.E.M. 鄧紫棋'), '邓紫棋');
  });
});

describe('LRC Lyrics Parser', () => {
  it('parses multi-timestamp LRC lines and tracks active line', () => {
    const sample = `
[ti:青花瓷]
[00:10.50]素胚勾勒出青花笔锋浓转淡
[00:18.00][01:20.00]天青色等烟雨 而我在等你
`;
    const parsed = parseLrc(sample);
    assert.equal(parsed.length, 3);
    assert.ok(Math.abs(parsed[0].time - 10.5) < 0.01);
    assert.ok(Math.abs(parsed[1].time - 18.0) < 0.01);
    assert.ok(Math.abs(parsed[2].time - 80.0) < 0.01);
    assert.equal(findActiveLyricIndex(parsed, 19), 1);
    assert.equal(findActiveLyricIndex(parsed, 85), 2);
  });
});

describe('Music Server URL & Proxy Builders', () => {
  const baseSubsonic: ServerConfig = {
    enabled: true,
    type: 'subsonic',
    url: 'https://music.example.com/',
    username: 'demo',
    password: 'secret',
    useProxy: true,
    customProxyUrl: '',
    maxBitRate: 192,
  };

  it('builds Subsonic salted token URL wrapped in proxy', () => {
    const url = buildSubsonicUrl(baseSubsonic, 'ping.view');
    assert.equal(url.startsWith('/api/proxy?url='), true);
    const decoded = decodeURIComponent(url.split('url=')[1]);
    assert.ok(decoded.includes('https://music.example.com/rest/ping.view?'));
    assert.ok(decoded.includes('u=demo'));
    assert.ok(decoded.includes('f=json'));
    assert.match(decoded, /t=[0-9a-f]{32}/);
  });

  it('builds Jellyfin stream URL with bitrate transcoding when maxBitRate > 0', () => {
    const jf: ServerConfig = {
      ...baseSubsonic,
      type: 'jellyfin',
      apiKey: 'tok123',
      userId: 'u1',
      useProxy: false,
      maxBitRate: 192,
    };
    const stream = getStreamUrl(jf, 'item-99');
    assert.ok(stream.includes('https://music.example.com/Audio/item-99/stream?'));
    assert.ok(stream.includes('AudioBitRate=192000'));
    assert.ok(stream.includes('api_key=tok123'));
    assert.ok(
      wrapWithProxy('http://192.168.1.5:4533/test', baseSubsonic).includes(
        '/api/proxy?url=http%3A%2F%2F192.168.1.5%3A4533%2Ftest',
      ),
    );
  });

  it('parses local audio filenames cleanly', () => {
    assert.deepEqual(parseAudioFileName('01. 周杰伦 - 稻香.flac'), {
      artist: '周杰伦',
      title: '稻香',
    });
    assert.deepEqual(parseAudioFileName('孤勇者.mp3'), {
      artist: '本地音频',
      title: '孤勇者',
    });
  });
});

describe('Listen 1 Playlist JSON Importer', () => {
  it('parses standard Listen 1 playerlists & favoriteplayerlists backup JSON', () => {
    const sampleBackup = JSON.stringify({
      playerlists: ['myplaylist_1'],
      favoriteplayerlists: ['neplaylist_2'],
      myplaylist_1: {
        is_mine: 1,
        info: { id: 'myplaylist_1', title: '我的华语私藏' },
        tracks: [
          {
            id: 'netrack_101',
            title: '青花瓷',
            artist: '周杰伦',
            album: '我很忙',
            img_url: 'http://example.com/qhc.jpg',
          },
          {
            id: 'netrack_102',
            title: '晴天',
            artist: '周杰伦',
            album: '叶惠美',
          },
        ],
      },
      neplaylist_2: {
        info: { id: 'neplaylist_2', title: '深夜循环' },
        tracks: [
          {
            id: 'qqtrack_201',
            title: '富士山下',
            artist: '陈奕迅',
          },
        ],
      },
    });

    const res = parseListen1Backup(sampleBackup);
    assert.equal(res.playlists.length, 2);
    assert.equal(res.totalTracks, 3);
    assert.equal(res.playlists[0].name, '我的华语私藏');
    assert.equal(res.playlists[0].tracks[0].coverUrl, 'https://example.com/qhc.jpg');
    assert.equal(res.playlists[1].name, '深夜循环');
  });

  it('parses single Listen 1 playlist JSON and rejects invalid files', () => {
    const single = JSON.stringify({
      info: { title: 'KTV 合唱' },
      tracks: [{ title: '突然好想你', artist: '五月天' }],
    });
    const res = parseListen1Backup(single);
    assert.equal(res.playlists.length, 1);
    assert.equal(res.playlists[0].name, 'KTV 合唱');
    assert.equal(res.playlists[0].tracks[0].artist, '五月天');

    assert.throws(() => parseListen1Backup('not json'), /JSON 文件格式无效/);
    assert.throws(() => parseListen1Backup('{}'), /未在 JSON 中找到有效的 Listen 1 歌单/);
  });
});

describe('Cloud Static Library (R2 / OSS / COS)', () => {
  it('normalizes base URLs and resolves asset URLs with optional token', () => {
    assert.equal(
      normalizeCloudBaseUrl('https://pub-123.r2.dev/library.json'),
      'https://pub-123.r2.dev',
    );
    assert.equal(
      normalizeCloudBaseUrl('https://cdn.example.com/music/'),
      'https://cdn.example.com/music',
    );
    assert.equal(
      resolveCloudAssetUrl('https://pub-123.r2.dev/', 'audio/pc-abc.m4a', 'k123'),
      'https://pub-123.r2.dev/audio/pc-abc.m4a?token=k123',
    );
    assert.throws(() => normalizeCloudBaseUrl('ftp://bad.host'), /仅支持/);
  });

  it('parses cloud library.json and matches Top 80 tracks cleanly', () => {
    const parsed = parseCloudManifest(
      {
        version: 1,
        name: '华语拾光云曲库',
        audioProfile: 'AAC 256k (.m4a)',
        tracks: [
          {
            id: 'pc-test01',
            title: '青花瓷',
            artist: '周杰伦',
            album: '我很忙',
            year: 2007,
            duration: 239,
            format: 'AAC 256k',
            audioPath: 'audio/pc-test01.m4a',
            coverPath: 'covers/pc-test01.jpg',
            lyricsPath: 'lyrics/pc-test01.lrc',
          },
        ],
      },
      'https://pub-demo.r2.dev/',
    );

    assert.equal(parsed.tracks.length, 1);
    assert.equal(parsed.tracks[0].cloudStreamUrl, 'https://pub-demo.r2.dev/audio/pc-test01.m4a');
    assert.equal(parsed.tracks[0].coverUrl, 'https://pub-demo.r2.dev/covers/pc-test01.jpg');
    assert.equal(parsed.tracks[0].cloudLyricsUrl, 'https://pub-demo.r2.dev/lyrics/pc-test01.lrc');

    const { mergedTopTracks, matchedCount } = matchTopTracksWithServer(
      MANDOPOP_TOP_TRACKS,
      parsed.tracks,
    );
    assert.equal(matchedCount, 1);
    const qhc = mergedTopTracks.find((t) => t.title === '青花瓷');
    assert.equal(qhc?.cloudStreamUrl, 'https://pub-demo.r2.dev/audio/pc-test01.m4a');
    assert.equal(qhc?.cloudLyricsUrl, 'https://pub-demo.r2.dev/lyrics/pc-test01.lrc');
  });

  it('detects domestic COS/OSS default domains requiring CORS Blob audio playback', () => {
    assert.equal(
      requiresBlobAudioFetch('https://mandotop-1250000000.cos.ap-guangzhou.myqcloud.com/audio/a.m4a'),
      true,
    );
    assert.equal(
      requiresBlobAudioFetch('https://mandotop.oss-cn-hangzhou.aliyuncs.com/audio/a.m4a'),
      true,
    );
    assert.equal(
      requiresBlobAudioFetch('https://music.example.com/audio/a.m4a'),
      false,
    );
    assert.equal(
      requiresBlobAudioFetch('https://mandotop-music.pages.dev/cloud/audio/a.m4a'),
      false,
    );
  });
});
