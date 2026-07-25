/**
 * ルールの純粋関数。副作用も乱数も持たない。
 */

import type { Declaration, GameMode, Track, TrackIndex } from './types';

export const MAX_TOKENS = 5;
export const SKIP_COST = 1;
export const STEAL_COST = 1;
export const FREE_CARD_COST = 3;
export const DEFAULT_TARGET_CARDS = 10;

export interface ModeRules {
  /** ゲーム開始時に配られるトークン枚数（協力モードはチーム共有） */
  initialTokens: number;
  /** ゲーム中にトークンを獲得できるか */
  canEarnTokens: boolean;
  /** カード獲得に「曲名＋アーティスト名」の正答が必要か */
  requiresTitleArtist: boolean;
  /** カード獲得に発売年の正答も必要か */
  requiresYear: boolean;
  /** 全員で1チーム（共有タイムライン・共有トークン） */
  cooperative: boolean;
}

const MODE_RULES: Record<GameMode, ModeRules> = {
  original: {
    initialTokens: 2,
    canEarnTokens: true,
    requiresTitleArtist: false,
    requiresYear: false,
    cooperative: false,
  },
  pro: {
    initialTokens: 5,
    canEarnTokens: false,
    requiresTitleArtist: true,
    requiresYear: false,
    cooperative: false,
  },
  expert: {
    initialTokens: 3,
    canEarnTokens: false,
    requiresTitleArtist: true,
    requiresYear: true,
    cooperative: false,
  },
  coop: {
    initialTokens: 5,
    canEarnTokens: false,
    requiresTitleArtist: false,
    requiresYear: false,
    cooperative: true,
  },
};

export function modeRules(mode: GameMode): ModeRules {
  return MODE_RULES[mode];
}

/** そのモードで申告画面を出す必要があるか */
export function needsDeclaration(mode: GameMode): boolean {
  const r = MODE_RULES[mode];
  return r.canEarnTokens || r.requiresTitleArtist;
}

/** 申告がカード獲得の条件を満たしているか */
export function satisfiesClaim(mode: GameMode, d: Declaration): boolean {
  const r = MODE_RULES[mode];
  if (!r.requiresTitleArtist) return true;
  if (!d.title || !d.artist) return false;
  if (r.requiresYear && !d.year) return false;
  return true;
}

/** その申告でトークンを1枚もらえるか（Original のみ） */
export function earnsToken(mode: GameMode, d: Declaration): boolean {
  const r = MODE_RULES[mode];
  return r.canEarnTokens && d.title && d.artist;
}

// ---------------------------------------------------------------------------
// 配置の正誤判定（§5.2）
// ---------------------------------------------------------------------------

/** タイムライン（トラックID列）を年の配列に変換する。 */
export function yearsOf(timeline: readonly string[], index: TrackIndex): number[] {
  return timeline.map((id) => {
    const t = index.get(id);
    if (!t) throw new Error(`unknown track id: ${id}`);
    return t.year;
  });
}

/**
 * 年配列 Y のスロット i に年 y を挿入したとき正しいか。
 *
 *   正解 ⟺ (i === 0 または Y[i-1] <= y) かつ (i === n または y <= Y[i])
 *
 * 等号を含めるのが肝心。「同じ年の曲は月日に関係なくどの順番でもよい」ため、
 * 同年カードが既にある場合は複数のスロットが同時に正解になる。
 */
export function isPlacementCorrect(years: readonly number[], slotIndex: number, y: number): boolean {
  const n = years.length;
  if (slotIndex < 0 || slotIndex > n) return false;
  const before = slotIndex === 0 ? -Infinity : (years[slotIndex - 1] as number);
  const after = slotIndex === n ? Infinity : (years[slotIndex] as number);
  return before <= y && y <= after;
}

/** 正解となるスロットを全て返す。 */
export function correctSlots(years: readonly number[], y: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= years.length; i++) {
    if (isPlacementCorrect(years, i, y)) out.push(i);
  }
  return out;
}

/**
 * 年の昇順を保ってタイムラインに挿入する。
 * 同年の場合は末尾側（後ろ）に入れる。トークン3枚での無条件獲得や
 * 正解時の確定配置に使う。
 */
export function insertSorted(timeline: readonly string[], trackId: string, index: TrackIndex): string[] {
  const track = index.get(trackId);
  if (!track) throw new Error(`unknown track id: ${trackId}`);
  const years = yearsOf(timeline, index);
  let i = years.length;
  for (let k = 0; k < years.length; k++) {
    if ((years[k] as number) > track.year) {
      i = k;
      break;
    }
  }
  const next = timeline.slice();
  next.splice(i, 0, trackId);
  return next;
}

/** 指定スロットに挿入する（正解確定後の実配置に使う）。 */
export function insertAt(timeline: readonly string[], trackId: string, slotIndex: number): string[] {
  const next = timeline.slice();
  next.splice(slotIndex, 0, trackId);
  return next;
}

// ---------------------------------------------------------------------------
// スティールの解決（§5.3）
// ---------------------------------------------------------------------------

export interface StealDecl {
  playerId: string;
  slotIndex: number;
  order: number;
}

export interface StealResolution {
  /** 実際にトークンが置かれた宣言（同一スロットの後着は却下される） */
  accepted: StealDecl[];
  /** 却下された宣言（トークンは消費しない） */
  rejected: StealDecl[];
}

/**
 * 同一スロットへの重複宣言は先着のみ有効。
 * 後着は「置けなかった」のでトークンを消費しない＝返却される。
 */
export function resolveStealDeclarations(steals: readonly StealDecl[]): StealResolution {
  const sorted = [...steals].sort((a, b) => a.order - b.order);
  const taken = new Set<number>();
  const accepted: StealDecl[] = [];
  const rejected: StealDecl[] = [];
  for (const s of sorted) {
    if (taken.has(s.slotIndex)) {
      rejected.push(s);
    } else {
      taken.add(s.slotIndex);
      accepted.push(s);
    }
  }
  return { accepted, rejected };
}

/**
 * 手番プレイヤーが外したとき、どのスティールがカードを奪うか。
 * 正解スロットにトークンを置いた最も早い宣言者が奪う。
 */
export function stealWinner(
  accepted: readonly StealDecl[],
  correct: readonly number[],
): StealDecl | null {
  const set = new Set(correct);
  for (const s of accepted) {
    if (set.has(s.slotIndex)) return s;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 山札のフィルタ
// ---------------------------------------------------------------------------

/** 選択したプロバイダで再生できる曲だけを残す。manual は全曲対象。 */
export function playableWith(track: Track, provider: string): boolean {
  switch (provider) {
    case 'manual':
      return true;
    case 'preview':
      return !!track.sources.preview?.url;
    case 'youtube':
      return !!track.sources.youtube?.videoId;
    case 'spotify':
      return !!track.sources.spotify?.uri;
    case 'appleMusic':
      return !!track.sources.appleMusic?.id;
    default:
      return false;
  }
}
