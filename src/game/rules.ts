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

/**
 * カードが取りうる時期の範囲。単位は「西暦0年1月からの通し月数」。
 *
 * 年しか分からない曲は、その年の1月〜12月のどこか、という幅のある区間になる。
 * 発売月まで分かっている曲は幅ゼロの区間になる。こうしておくと、精度の違う
 * カードが同じ盤面に並んでも矛盾なく比較できる。
 */
export interface Span {
  min: number;
  max: number;
}

const MONTHS = 12;

/** "2023-04" / "2023-04-21" から月を取る。年だけなら null。 */
function monthOf(releaseDate: string | undefined): number | null {
  if (!releaseDate) return null;
  const m = /^\d{4}-(\d{2})/.exec(releaseDate);
  if (!m) return null;
  const month = Number(m[1]);
  return month >= 1 && month <= MONTHS ? month : null;
}

export function spanOf(track: Track): Span {
  const base = track.year * MONTHS;
  const month = monthOf(track.releaseDate);
  return month == null
    ? { min: base, max: base + MONTHS - 1 }
    : { min: base + month - 1, max: base + month - 1 };
}

/** 分かっていれば発売月(1-12)、分からなければ null。表示の出し分けに使う。 */
export function releaseMonth(track: Track): number | null {
  return monthOf(track.releaseDate);
}

/** 表示用。"1985" または "2023年4月"。 */
export function formatRelease(track: Track): string {
  const month = monthOf(track.releaseDate);
  return month == null ? String(track.year) : `${track.year}年${month}月`;
}

/**
 * 申告の2つめに何を訊くか。
 *
 * アニソンで「アーティスト名」を訊くのは、当てにくいわりに盛り上がらない。
 * 何のアニメの曲かを当てる方が面白いので、作品名を持つ曲ではそちらを訊く。
 * 声優のソロ曲のように作品に紐づかない曲は work を持たないので、従来どおり
 * アーティスト名になる。パック単位ではなく曲単位で切り替わるため、パックを
 * 混ぜて遊んでも破綻しない。
 *
 * 曲名と作品名が同じ曲（「鉄腕アトム」など）では作品名が当てる要素にならない
 * ので、アーティスト名に倒す。
 */
export function secondClaim(track: Track): { key: 'work' | 'artist'; label: string; value: string } {
  const work = track.work?.trim();
  if (work && work !== track.title.trim()) return { key: 'work', label: '作品名', value: work };
  return { key: 'artist', label: 'アーティスト名', value: track.artist };
}

/** タイムライン（トラックID列）を区間の配列に変換する。 */
export function spansOf(timeline: readonly string[], index: TrackIndex): Span[] {
  return timeline.map((id) => {
    const t = index.get(id);
    if (!t) throw new Error(`unknown track id: ${id}`);
    return spanOf(t);
  });
}

/**
 * 区間列 S のスロット i に区間 s を挿入したとき正しいか。
 *
 *   正解 ⟺ (i === 0 または S[i-1].min <= s.max) かつ (i === n または s.min <= S[i].max)
 *
 * 「左隣以降であることがあり得る」かつ「右隣以前であることがあり得る」なら正解、
 * という判定。順序が確定できない組み合わせは、どちらに置いても正解になる。
 *
 * 年精度だけの盤面では min === max === 年 なので、これは公式ルールの
 * 「同じ年の曲は月日に関係なくどの順番でもよい」と完全に一致する。等号を含める
 * ことが肝心なのも同じ。月精度が混ざると、同年でも月が分かっている曲同士は
 * 順序が確定し、年しか分からない曲との間だけが入れ替え自由になる。
 */
export function isPlacementCorrect(
  spans: readonly Span[],
  slotIndex: number,
  span: Span,
): boolean {
  const n = spans.length;
  if (slotIndex < 0 || slotIndex > n) return false;
  const before = slotIndex === 0 ? null : (spans[slotIndex - 1] as Span);
  const after = slotIndex === n ? null : (spans[slotIndex] as Span);
  if (before && before.min > span.max) return false;
  if (after && span.min > after.max) return false;
  return true;
}

/** 正解となるスロットを全て返す。 */
export function correctSlots(spans: readonly Span[], span: Span): number[] {
  const out: number[] = [];
  for (let i = 0; i <= spans.length; i++) {
    if (isPlacementCorrect(spans, i, span)) out.push(i);
  }
  return out;
}

/**
 * 矛盾しない位置に挿入する。入れられる位置が複数あるときは最も後ろを選ぶ
 * （同年カードは既存の後ろに入る、という従来の挙動を保つ）。
 * トークン3枚での無条件獲得や、スティール成功時の確定配置に使う。
 */
export function insertSorted(timeline: readonly string[], trackId: string, index: TrackIndex): string[] {
  const track = index.get(trackId);
  if (!track) throw new Error(`unknown track id: ${trackId}`);
  const slots = correctSlots(spansOf(timeline, index), spanOf(track));
  const at = slots.length > 0 ? (slots[slots.length - 1] as number) : timeline.length;
  return insertAt(timeline, trackId, at);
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
