/**
 * ゲームエンジン。reducer は純粋関数：(state, action, index) -> state。
 * 乱数はセットアップ時のシードにのみ依存する。
 */

import { shuffle } from './deck';
import {
  FREE_CARD_COST,
  MAX_TOKENS,
  SKIP_COST,
  STEAL_COST,
  correctSlots,
  earnsToken,
  insertAt,
  insertSorted,
  modeRules,
  resolveStealDeclarations,
  satisfiesClaim,
  spanOf,
  spansOf,
  stealWinner,
} from './rules';
import {
  SCHEMA_VERSION,
  type Declaration,
  type GameConfig,
  type GameState,
  type LogEntry,
  type Player,
  type TrackIndex,
  type TurnOutcome,
} from './types';

export type Action =
  | { type: 'START_PLAYBACK' }
  | { type: 'FINISH_PLAYBACK' }
  | { type: 'SKIP_TRACK' }
  | { type: 'CLAIM_FREE_CARD'; playerId: string }
  | { type: 'PLACE_CARD'; slotIndex: number }
  | { type: 'DECLARE_STEAL'; playerId: string; slotIndex: number }
  | { type: 'WITHDRAW_STEAL'; playerId: string }
  | { type: 'CLOSE_STEAL_WINDOW' }
  | { type: 'RESOLVE'; declaration: Declaration }
  | { type: 'NEXT_TURN' };

/** 協力モードのチームを指す擬似プレイヤーID。 */
export const TEAM_ID = '@team';

// ---------------------------------------------------------------------------
// セットアップ
// ---------------------------------------------------------------------------

export interface SetupOptions {
  config: GameConfig;
  playerNames: string[];
  /** 山札の候補（プロバイダでフィルタ済みのトラックID） */
  trackIds: string[];
  index: TrackIndex;
}

export function createGame({ config, playerNames, trackIds, index }: SetupOptions): GameState {
  const rules = modeRules(config.mode);
  const needed = playerNames.length + 1;
  if (trackIds.length < needed) {
    throw new Error(`曲が足りません（必要 ${needed} 曲 / 利用可能 ${trackIds.length} 曲）`);
  }

  const deck = shuffle(trackIds, config.seed);
  const players: Player[] = [];
  const sharedTimeline: string[] = [];

  if (rules.cooperative) {
    // チームで1本のタイムライン。起点として1枚だけ表向きに置く。
    sharedTimeline.push(deck.shift() as string);
    for (const name of playerNames) {
      players.push({ id: nextPlayerId(players), name, timeline: [], tokens: 0 });
    }
  } else {
    for (const name of playerNames) {
      const start = deck.shift() as string;
      players.push({
        id: nextPlayerId(players),
        name,
        timeline: [start],
        tokens: config.tokensEnabled ? rules.initialTokens : 0,
      });
    }
  }

  const state: GameState = {
    schemaVersion: SCHEMA_VERSION,
    config,
    players,
    sharedTokens: rules.cooperative && config.tokensEnabled ? rules.initialTokens : 0,
    sharedTimeline,
    deck,
    discard: [],
    turn: {
      activePlayerIndex: 0,
      currentTrackId: null,
      phase: 'idle',
      placementIndex: null,
      steals: [],
    },
    outcome: null,
    winnerIds: [],
    log: [{ t: 'setup', players: playerNames, mode: config.mode }],
  };

  return drawForTurn(state, index);
}

function nextPlayerId(players: readonly Player[]): string {
  return `p${players.length + 1}`;
}

// ---------------------------------------------------------------------------
// 参照ヘルパ
// ---------------------------------------------------------------------------

export function activePlayer(state: GameState): Player {
  const p = state.players[state.turn.activePlayerIndex];
  if (!p) throw new Error('active player out of range');
  return p;
}

/** 今の手番で配置対象になるタイムライン（協力モードは共有タイムライン）。 */
export function activeTimeline(state: GameState): string[] {
  return modeRules(state.config.mode).cooperative
    ? state.sharedTimeline
    : activePlayer(state).timeline;
}

/** DJ役（手番プレイヤーの右隣＝1つ前のプレイヤー）。 */
export function djPlayer(state: GameState): Player {
  const n = state.players.length;
  const i = (state.turn.activePlayerIndex - 1 + n) % n;
  return state.players[i] as Player;
}

export function tokensOf(state: GameState, playerId: string): number {
  if (modeRules(state.config.mode).cooperative) return state.sharedTokens;
  return state.players.find((p) => p.id === playerId)?.tokens ?? 0;
}

/** スティール宣言できるプレイヤーがいるか。 */
export function canAnyoneSteal(state: GameState): boolean {
  const { config } = state;
  if (!config.stealEnabled || !config.tokensEnabled) return false;
  if (modeRules(config.mode).cooperative) return false;
  return state.players.some(
    (p, i) => i !== state.turn.activePlayerIndex && p.tokens >= STEAL_COST,
  );
}

/**
 * 決着した場合に誰がカードを受け取るかの予測。申告画面で「誰が答えるのか」を
 * 出すために使う。RESOLVE 前に呼ぶこと。
 */
export function prospectiveRecipient(state: GameState, index: TrackIndex): Player | null {
  const { turn } = state;
  if (turn.currentTrackId == null || turn.placementIndex == null) return null;
  const track = index.get(turn.currentTrackId);
  if (!track) return null;
  const correct = correctSlots(spansOf(activeTimeline(state), index), spanOf(track));
  if (correct.includes(turn.placementIndex)) return activePlayer(state);
  const { accepted } = resolveStealDeclarations(turn.steals);
  const winner = stealWinner(accepted, correct);
  if (!winner) return null;
  return state.players.find((p) => p.id === winner.playerId) ?? null;
}

// ---------------------------------------------------------------------------
// reducer
// ---------------------------------------------------------------------------

export function reduce(state: GameState, action: Action, index: TrackIndex): GameState {
  switch (action.type) {
    case 'START_PLAYBACK':
      if (state.turn.phase !== 'idle' || state.turn.currentTrackId == null) return state;
      return withTurn(state, { phase: 'playing' });

    case 'FINISH_PLAYBACK':
      if (state.turn.phase !== 'playing') return state;
      return withTurn(state, { phase: 'placing' });

    case 'SKIP_TRACK':
      return skipTrack(state, index);

    case 'CLAIM_FREE_CARD':
      return claimFreeCard(state, action.playerId, index);

    case 'PLACE_CARD':
      return placeCard(state, action.slotIndex);

    case 'DECLARE_STEAL':
      return declareSteal(state, action.playerId, action.slotIndex);

    case 'WITHDRAW_STEAL': {
      if (state.turn.phase !== 'steal_window') return state;
      const steals = state.turn.steals
        .filter((s) => s.playerId !== action.playerId)
        .map((s, i) => ({ ...s, order: i + 1 }));
      return withTurn(state, { steals });
    }

    case 'CLOSE_STEAL_WINDOW':
      if (state.turn.phase !== 'steal_window') return state;
      return withTurn(state, { phase: 'revealing' });

    case 'RESOLVE':
      return resolve(state, action.declaration, index);

    case 'NEXT_TURN':
      return nextTurn(state, index);

    default:
      return state;
  }
}

function withTurn(state: GameState, patch: Partial<GameState['turn']>): GameState {
  return { ...state, turn: { ...state.turn, ...patch } };
}

function log(state: GameState, entry: LogEntry): GameState {
  return { ...state, log: [...state.log, entry] };
}

/** 山札から1枚引いて手番の曲にする。山札が尽きたら終局。 */
function drawForTurn(state: GameState, index: TrackIndex): GameState {
  if (state.deck.length === 0) {
    return finishByExhaustion(state, index);
  }
  const [next, ...rest] = state.deck;
  const trackId = next as string;
  const s: GameState = {
    ...state,
    deck: rest,
    turn: {
      ...state.turn,
      currentTrackId: trackId,
      phase: 'idle',
      placementIndex: null,
      steals: [],
    },
  };
  return log(s, { t: 'draw', trackId, playerId: activePlayer(s).id });
}

/** 山札切れ。最も長いタイムラインを持つプレイヤーの勝ちとする。 */
function finishByExhaustion(state: GameState, _index: TrackIndex): GameState {
  const rules = modeRules(state.config.mode);
  if (rules.cooperative) {
    return log(
      { ...state, turn: { ...state.turn, currentTrackId: null, phase: 'finished' } },
      { t: 'lose', reason: 'outOfCards' },
    );
  }
  const best = Math.max(...state.players.map((p) => p.timeline.length));
  const winnerIds = state.players.filter((p) => p.timeline.length === best).map((p) => p.id);
  return log(
    {
      ...state,
      winnerIds,
      turn: { ...state.turn, currentTrackId: null, phase: 'finished' },
    },
    { t: 'win', playerIds: winnerIds },
  );
}

// ---------------------------------------------------------------------------
// トークンの使用
// ---------------------------------------------------------------------------

function spendTokens(state: GameState, playerId: string, amount: number): GameState {
  if (modeRules(state.config.mode).cooperative) {
    return { ...state, sharedTokens: Math.max(0, state.sharedTokens - amount) };
  }
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, tokens: Math.max(0, p.tokens - amount) } : p,
    ),
  };
}

function skipTrack(state: GameState, index: TrackIndex): GameState {
  const { phase, currentTrackId } = state.turn;
  if (phase !== 'idle' && phase !== 'playing') return state;
  if (currentTrackId == null) return state;
  const player = activePlayer(state);
  if (!state.config.tokensEnabled || tokensOf(state, player.id) < SKIP_COST) return state;

  let s = spendTokens(state, player.id, SKIP_COST);
  s = { ...s, discard: [...s.discard, currentTrackId] };
  s = log(s, { t: 'skip', playerId: player.id, trackId: currentTrackId });
  return drawForTurn(s, index);
}

/**
 * トークン3枚で山札の一番上のカードを年を当てずに獲得する。
 * 曲が流れる前（idle）にしか宣言できない。
 */
function claimFreeCard(state: GameState, playerId: string, index: TrackIndex): GameState {
  const { phase, currentTrackId } = state.turn;
  if (phase !== 'idle' || currentTrackId == null) return state;
  if (!state.config.tokensEnabled) return state;
  if (tokensOf(state, playerId) < FREE_CARD_COST) return state;

  let s = spendTokens(state, playerId, FREE_CARD_COST);
  const rules = modeRules(s.config.mode);
  if (rules.cooperative) {
    s = { ...s, sharedTimeline: insertSorted(s.sharedTimeline, currentTrackId, index) };
  } else {
    s = {
      ...s,
      players: s.players.map((p) =>
        p.id === playerId ? { ...p, timeline: insertSorted(p.timeline, currentTrackId, index) } : p,
      ),
    };
  }
  s = log(s, { t: 'freeCard', playerId, trackId: currentTrackId });

  const won = checkWin(s);
  if (won.winnerIds.length > 0) {
    return log({ ...won, turn: { ...won.turn, phase: 'finished' } }, {
      t: 'win',
      playerIds: won.winnerIds,
    });
  }
  // 一番上のカードは消費されたので、この手番のために次の1枚を引き直す。
  return drawForTurn(s, index);
}

// ---------------------------------------------------------------------------
// 配置・スティール
// ---------------------------------------------------------------------------

function placeCard(state: GameState, slotIndex: number): GameState {
  if (state.turn.phase !== 'placing') return state;
  const len = activeTimeline(state).length;
  if (slotIndex < 0 || slotIndex > len) return state;

  const s = log(withTurn(state, { placementIndex: slotIndex }), {
    t: 'place',
    playerId: activePlayer(state).id,
    slotIndex,
  });
  return withTurn(s, { phase: canAnyoneSteal(s) ? 'steal_window' : 'revealing' });
}

function declareSteal(state: GameState, playerId: string, slotIndex: number): GameState {
  if (state.turn.phase !== 'steal_window') return state;
  if (playerId === activePlayer(state).id) return state;
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.tokens < STEAL_COST) return state;
  if (state.turn.steals.some((s) => s.playerId === playerId)) return state;

  const len = activeTimeline(state).length;
  if (slotIndex < 0 || slotIndex > len) return state;
  // 手番プレイヤーと同じスロットは指定できない（そこが正解なら奪えないため）
  if (slotIndex === state.turn.placementIndex) return state;

  const steals = [...state.turn.steals, { playerId, slotIndex, order: state.turn.steals.length + 1 }];
  return log(withTurn(state, { steals }), { t: 'steal', playerId, slotIndex });
}

// ---------------------------------------------------------------------------
// 決着
// ---------------------------------------------------------------------------

function resolve(state: GameState, declaration: Declaration, index: TrackIndex): GameState {
  const { turn, config } = state;
  if (turn.phase !== 'revealing') return state;
  if (turn.currentTrackId == null || turn.placementIndex == null) return state;

  const trackId = turn.currentTrackId;
  const track = index.get(trackId);
  if (!track) throw new Error(`unknown track id: ${trackId}`);

  const rules = modeRules(config.mode);
  const timeline = activeTimeline(state);
  const correct = correctSlots(spansOf(timeline, index), spanOf(track));
  const placementCorrect = correct.includes(turn.placementIndex);

  const outcome: TurnOutcome = {
    trackId,
    placementCorrect,
    placementIndex: turn.placementIndex,
    correctSlots: correct,
    awardedTo: null,
    stolenBy: null,
    failedClaim: false,
    tokensGained: 0,
    tokensLost: 0,
    tokensForfeited: 0,
  };

  let s: GameState = state;
  let teamLost = false;

  if (rules.cooperative) {
    if (placementCorrect) {
      s = { ...s, sharedTimeline: insertAt(timeline, trackId, turn.placementIndex) };
      outcome.awardedTo = TEAM_ID;
    } else {
      s = { ...s, discard: [...s.discard, trackId] };
      if (config.tokensEnabled) {
        if (s.sharedTokens <= 0) {
          // 失うトークンがない＝敗北
          teamLost = true;
        } else {
          s = { ...s, sharedTokens: s.sharedTokens - 1 };
          outcome.tokensLost = 1;
        }
      }
    }
  } else {
    const { accepted } = resolveStealDeclarations(turn.steals);
    // 実際にトークンを置けた宣言だけがコストを払い、結果に関わらず没収される。
    for (const st of accepted) {
      s = spendTokens(s, st.playerId, STEAL_COST);
    }
    outcome.tokensForfeited = accepted.length;

    const winner = placementCorrect ? null : stealWinner(accepted, correct);
    const recipientId = placementCorrect ? activePlayer(state).id : winner?.playerId ?? null;

    if (recipientId && satisfiesClaim(config.mode, declaration)) {
      s = {
        ...s,
        players: s.players.map((p) => {
          if (p.id !== recipientId) return p;
          // 手番プレイヤーは自分が選んだスロットへ、スティール成功者は
          // 自分のタイムラインの正しい位置へ入れる。
          const timelineNext = placementCorrect
            ? insertAt(p.timeline, trackId, turn.placementIndex as number)
            : insertSorted(p.timeline, trackId, index);
          return { ...p, timeline: timelineNext };
        }),
      };
      outcome.awardedTo = recipientId;
      if (!placementCorrect) outcome.stolenBy = recipientId;
    } else {
      if (recipientId) outcome.failedClaim = true;
      s = { ...s, discard: [...s.discard, trackId] };
    }

    // トークン獲得（Original のみ／配置の正誤とは無関係）
    if (config.tokensEnabled && earnsToken(config.mode, declaration)) {
      const activeId = activePlayer(state).id;
      s = {
        ...s,
        players: s.players.map((p) =>
          p.id === activeId && p.tokens < MAX_TOKENS ? { ...p, tokens: p.tokens + 1 } : p,
        ),
      };
      const before = state.players.find((p) => p.id === activeId)?.tokens ?? 0;
      if (before < MAX_TOKENS) outcome.tokensGained = 1;
    }
  }

  s = log({ ...s, outcome, turn: { ...s.turn, phase: 'resolved' } }, { t: 'resolve', outcome });

  if (teamLost) {
    return log(s, { t: 'lose', reason: 'outOfTokens' });
  }
  const won = checkWin(s);
  if (won.winnerIds.length > 0) {
    return log(won, { t: 'win', playerIds: won.winnerIds });
  }
  return s;
}

function checkWin(state: GameState): GameState {
  const rules = modeRules(state.config.mode);
  const target = state.config.targetCards;
  if (rules.cooperative) {
    return state.sharedTimeline.length >= target ? { ...state, winnerIds: [TEAM_ID] } : state;
  }
  const winnerIds = state.players.filter((p) => p.timeline.length >= target).map((p) => p.id);
  return winnerIds.length > 0 ? { ...state, winnerIds } : state;
}

function nextTurn(state: GameState, index: TrackIndex): GameState {
  if (state.turn.phase !== 'resolved') return state;
  if (state.winnerIds.length > 0) {
    return withTurn(state, { phase: 'finished' });
  }
  // 協力モードでトークンが尽きて敗北しているケース
  const lost = state.log.at(-1);
  if (lost && lost.t === 'lose') {
    return withTurn(state, { phase: 'finished' });
  }
  const next: GameState = {
    ...state,
    outcome: null,
    turn: {
      ...state.turn,
      activePlayerIndex: (state.turn.activePlayerIndex + 1) % state.players.length,
      currentTrackId: null,
      placementIndex: null,
      steals: [],
      phase: 'idle',
    },
  };
  return drawForTurn(next, index);
}
