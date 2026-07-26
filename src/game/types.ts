/**
 * 音年表 / Year Line — 型定義
 *
 * ゲーム状態には「曲のID」しか持たせない。曲のメタデータ（曲名・年など）は
 * 別管理の TrackIndex から引く。これがネタバレ防止の基礎になる：
 * 状態を UI にそのまま渡しても曲情報は漏れない。
 */

// ---------------------------------------------------------------------------
// 問題プール
// ---------------------------------------------------------------------------

export type YearSource = 'manual' | 'wikipedia' | 'musicbrainz' | 'itunes';
/**
 * 年の裏取りの度合い。
 *   high   … 人が書いた年、または独立した2ソースが一致した年
 *   medium … 1ソースでしか確認できていない年
 *   low    … 裏が取れていない年（生成時に落とすので、通常はパックに入らない）
 */
export type YearConfidence = 'high' | 'medium' | 'low';

export interface PreviewSource {
  url: string;
  durationSec: number;
  provider: string;
  verifiedAt?: string;
}

export interface TrackSources {
  preview?: PreviewSource;
  spotify?: { uri: string };
  youtube?: { videoId: string; startSec?: number };
  appleMusic?: { id: string };
}

export interface Track {
  /** 例: "mb:7a8bcd12-..." （MusicBrainz recording MBID）または "seed:..." */
  id: string;
  title: string;
  artist: string;
  /** 原曲の初出年。これが正解データ。 */
  year: number;
  /**
   * 分かっている場合の発売時期。"YYYY-MM" または "YYYY-MM-DD"。
   * 年しか分からない曲では省略され、その年のどこか、として扱われる。
   * 令和パックのように同年の曲が密集するパックで月まで判定するために使う。
   */
  releaseDate?: string;
  /**
   * その曲が使われた作品名（アニメのタイトルなど）。
   *
   * アニソンで「アーティスト名を当てろ」は当てにくいわりに盛り上がらない。
   * 何のアニメの曲かを当てる方がずっと面白いので、これがある曲では申告の
   * 2つめをアーティスト名ではなく作品名にする（rules.secondClaim）。
   * 曲名がそのまま作品名の曲（「鉄腕アトム」など）では空にしておく。
   * 当てる要素にならないため。
   */
  work?: string;
  yearSource: YearSource;
  yearConfidence: YearConfidence;
  artworkUrl?: string;
  sources: TrackSources;
  tags?: string[];
}

export interface PackTheme {
  /** アクセントの色相 (0-359)。パックごとの見分けに使う。 */
  hue: number;
}

export interface Pack {
  id: string;
  name: string;
  locale: string;
  version: string;
  yearRange: [number, number];
  theme?: PackTheme;
  tracks: Track[];
}

/** id -> Track。ゲーム状態の外側に置く。 */
export type TrackIndex = ReadonlyMap<string, Track>;

// ---------------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------------

export type GameMode = 'original' | 'pro' | 'expert' | 'coop';

/**
 * `manual` は音源APIを一切使わず、DJが自前の音楽アプリで曲を流す運用モード。
 * プレビューURLを持たないパックでも遊べるようにするための最終フォールバック。
 */
export type ProviderId = 'preview' | 'manual' | 'youtube' | 'spotify' | 'appleMusic';

/** 再生開始の方式（§6.2） */
export type StartMode = 'countdown' | 'facedown';

export interface GameConfig {
  mode: GameMode;
  targetCards: number;
  provider: ProviderId;
  packIds: string[];
  clipSec: number;
  revealDelaySec: number;
  startMode: StartMode;
  tokensEnabled: boolean;
  stealEnabled: boolean;
  /** シャッフルの再現性のため */
  seed: number;
}

export interface Player {
  id: string;
  name: string;
  /** 年の昇順に並んだトラックID列。 */
  timeline: string[];
  tokens: number;
}

// ---------------------------------------------------------------------------
// 手番
// ---------------------------------------------------------------------------

export type Phase =
  | 'idle'
  | 'playing'
  | 'placing'
  | 'steal_window'
  | 'revealing'
  | 'resolved'
  | 'finished';

export interface Steal {
  playerId: string;
  slotIndex: number;
  /** 宣言順（1始まり）。同一スロットは先着のみ有効。 */
  order: number;
}

export interface TurnState {
  activePlayerIndex: number;
  currentTrackId: string | null;
  phase: Phase;
  /** placing 完了後にセットされる。 */
  placementIndex: number | null;
  steals: Steal[];
}

/** 申告（Pro/Expert のカード獲得条件、Original のトークン獲得条件） */
export interface Declaration {
  title: boolean;
  /**
   * 2つめの項目を言えたか。
   *
   * 何を訊くかは曲によって変わる（作品名を持つ曲では作品名、それ以外は
   * アーティスト名）。どちらを訊いたかは rules.secondClaim が決めるので、
   * ここは「2つめを言えたかどうか」だけを持つ。
   */
  artist: boolean;
  year: boolean;
}

/** 1手番の決着内容。UI 表示用に resolved フェーズで保持する。 */
export interface TurnOutcome {
  trackId: string;
  placementCorrect: boolean;
  /** 手番プレイヤーの置いたスロット。 */
  placementIndex: number | null;
  /** 正解となるスロット（複数あり得る：同年カードがある場合） */
  correctSlots: number[];
  /** カードを獲得したプレイヤー。null なら捨て札。 */
  awardedTo: string | null;
  /** カードを奪ったプレイヤー（スティール成功時） */
  stolenBy: string | null;
  /** 申告条件を満たせずカードを失った場合 true */
  failedClaim: boolean;
  tokensGained: number;
  tokensLost: number;
  /** 没収されたスティールトークン数 */
  tokensForfeited: number;
}

// ---------------------------------------------------------------------------
// ゲーム状態
// ---------------------------------------------------------------------------

export type LogEntry =
  | { t: 'setup'; players: string[]; mode: GameMode }
  | { t: 'draw'; trackId: string; playerId: string }
  | { t: 'skip'; playerId: string; trackId: string }
  | { t: 'freeCard'; playerId: string; trackId: string }
  | { t: 'place'; playerId: string; slotIndex: number }
  | { t: 'steal'; playerId: string; slotIndex: number }
  | { t: 'resolve'; outcome: TurnOutcome }
  | { t: 'win'; playerIds: string[] }
  | { t: 'lose'; reason: 'outOfTokens' | 'outOfCards' };

export const SCHEMA_VERSION = 1;

export interface GameState {
  schemaVersion: number;
  config: GameConfig;
  players: Player[];
  /** 協力モードの共有トークン。それ以外では未使用。 */
  sharedTokens: number;
  /** 協力モードの共有タイムライン。それ以外では未使用。 */
  sharedTimeline: string[];
  deck: string[];
  discard: string[];
  turn: TurnState;
  outcome: TurnOutcome | null;
  winnerIds: string[];
  log: LogEntry[];
}
