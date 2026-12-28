import type { Track } from '../types/music';

/**
 * Common Traditional-to-Simplified character map for Mandopop song/artist matching
 * (so libraries tagged in Traditional Chinese e.g. 周杰倫 / 愛情轉移 match seamlessly).
 */
const T2S_MAP: Record<string, string> = {
  妳: '你', 愛: '爱', 說: '说', 聽: '听', 開: '开', 風: '风', 夢: '梦', 雲: '云',
  淚: '泪', 離: '离', 無: '无', 為: '为', 這: '这', 裡: '里', 裏: '里', 來: '来',
  時: '时', 後: '后', 與: '与', 紅: '红', 藍: '蓝', 燈: '灯', 願: '愿', 憂: '忧',
  誰: '谁', 飛: '飞', 車: '车', 門: '门', 問: '问', 聞: '闻', 聲: '声', 樂: '乐',
  傷: '伤', 獨: '独', 錯: '错', 過: '过', 記: '记', 憶: '忆', 給: '给', 點: '点',
  雙: '双', 隻: '只', 還: '还', 遠: '远', 邊: '边', 陽: '阳', 陰: '阴', 飄: '飘',
  麥: '麦', 龍: '龙', 華: '华', 國: '国', 語: '语', 傑: '杰', 倫: '伦', 陳: '陈',
  鄧: '邓', 張: '张', 楊: '杨', 劉: '刘', 趙: '赵', 蘇: '苏', 許: '许', 謝: '谢',
  盧: '卢', 韋: '韦', 單: '单', 純: '纯', 孫: '孙', 齊: '齐', 蕭: '萧', 黃: '黄',
  葉: '叶', 萬: '万', 東: '东', 轉: '转', 學: '学', 會: '会', 戀: '恋', 煙: '烟',
  冷: '冷', 隱: '隐', 翅: '翅', 懷: '怀', 祕: '秘', 歸: '归', 窩: '窝', 謊: '谎',
  妃: '妃', 顏: '颜', 傳: '传', 忘: '忘', 劇: '剧', 演: '演', 員: '员', 氣: '气',
  魚: '鱼', 醜: '丑', 奴: '奴', 兒: '儿', 體: '体', 散: '散', 載: '载', 藥: '药',
  偉: '伟', 寫: '写', 號: '号', 失: '失', 聯: '联', 滿: '满', 覺: '觉', 實: '实',
  歡: '欢', 喜: '喜', 經: '经', 歷: '历', 舊: '旧', 對: '对', 歲: '岁', 畫: '画',
  變: '变', 讓: '让', 難: '难', 總: '总', 終: '终', 結: '结', 場: '场', 樣: '样',
  應: '应', 該: '该', 嗎: '吗', 麼: '么', 沒: '没', 現: '现', 電: '电', 影: '影',
  視: '视', 靜: '静', 節: '节', 奏: '奏', 輕: '轻', 溫: '温', 暖: '暖', 閃: '闪',
  亮: '亮', 醒: '醒', 擁: '拥', 抱: '抱', 牽: '牵', 掛: '挂', 緣: '缘', 分: '分',
  嘆: '叹', 息: '息', 塵: '尘', 埃: '埃', 櫻: '樱', 楓: '枫', 殘: '残', 費: '费',
  賣: '卖', 買: '买',
};

export function toSimplifiedBasic(str: string): string {
  let out = '';
  for (const ch of str) {
    out += T2S_MAP[ch] ?? ch;
  }
  return out;
}

export function normalizeMatchKey(raw: string): string {
  return toSimplifiedBasic(raw)
    .toLowerCase()
    .replace(/鱼丁糸/g, '苏打绿')
    .replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]|【[^】]*】/g, '')
    .replace(/g\.e\.m\.?|feat\.?|ft\.?/gi, '')
    .replace(/[\s\-_'".,!?&/·•:：;；~～]/g, '');
}

const PENALTY_VERSION_RE = /伴奏|纯音乐|karaoke|instrumental|dj|remix|翻唱|cover/i;

function scoreCandidate(curated: Track, candidate: Track): number {
  const cTitle = normalizeMatchKey(curated.title);
  const sTitle = normalizeMatchKey(candidate.title);
  if (!cTitle || !sTitle) return 0;

  let titleScore = 0;
  if (sTitle === cTitle) {
    titleScore = 70;
  } else if (sTitle.includes(cTitle) || cTitle.includes(sTitle)) {
    const ratio = Math.min(cTitle.length, sTitle.length) / Math.max(cTitle.length, sTitle.length);
    if (ratio >= 0.65) titleScore = 45;
  }
  if (titleScore === 0) return 0;

  // Match artist (handle duets like "周杰伦 & 费玉清")
  const curatedArtists = curated.artist
    .split(/[&/、,]/)
    .map((a) => normalizeMatchKey(a))
    .filter(Boolean);
  const sArtist = normalizeMatchKey(candidate.artist);

  let artistScore = 0;
  for (const ca of curatedArtists) {
    if (sArtist === ca) {
      artistScore = Math.max(artistScore, 40);
    } else if (sArtist.includes(ca) || ca.includes(sArtist)) {
      artistScore = Math.max(artistScore, 30);
    }
  }
  if (artistScore === 0) return 0;

  let bonus = 0;
  if (PENALTY_VERSION_RE.test(candidate.title)) bonus -= 40;
  if (/live|现场/i.test(candidate.title)) bonus -= 10;
  if (candidate.serverFormat?.toUpperCase() === 'FLAC') bonus += 6;

  return titleScore + artistScore + bonus;
}

export interface MatchResult {
  mergedTopTracks: Track[];
  matchedCount: number;
}

/**
 * Matches curated Top 80 songs against tracks from the user's private music server
 * (Navidrome / Subsonic / Jellyfin), upgrading matched entries to full server streaming.
 */
export function matchTopTracksWithServer(
  curatedTracks: Track[],
  serverTracks: Track[],
): MatchResult {
  if (serverTracks.length === 0) {
    return { mergedTopTracks: curatedTracks, matchedCount: 0 };
  }

  let matchedCount = 0;
  const mergedTopTracks = curatedTracks.map((curated) => {
    let best: Track | null = null;
    let bestScore = 0;

    for (const candidate of serverTracks) {
      const score = scoreCandidate(curated, candidate);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best && bestScore >= 75) {
      matchedCount += 1;
      return {
        ...curated,
        serverTrackId: best.serverTrackId || curated.serverTrackId,
        serverType: best.serverType || curated.serverType,
        pcTrackId: best.pcTrackId || curated.pcTrackId,
        cloudStreamUrl: best.cloudStreamUrl || curated.cloudStreamUrl,
        cloudLyricsUrl: best.cloudLyricsUrl || curated.cloudLyricsUrl,
        hasLyrics: best.hasLyrics || curated.hasLyrics,
        serverFormat: best.serverFormat || curated.serverFormat,
        serverBitRate: best.serverBitRate || curated.serverBitRate,
        serverCoverId: best.serverCoverId || curated.serverCoverId,
        duration: best.duration ?? curated.duration,
        coverUrl: best.coverUrl || curated.coverUrl,
        coverMimeType: best.coverMimeType || curated.coverMimeType,
      };
    }
    return curated;
  });

  return { mergedTopTracks, matchedCount };
}
