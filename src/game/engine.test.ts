import { describe, expect, it } from 'vitest';
import {
  TEAM_ID,
  activeTimeline,
  canAnyoneSteal,
  createGame,
  prospectiveRecipient,
  reduce,
  type Action,
} from './engine';
import { FULL_DECLARATION, NO_DECLARATION, makeIndex, makeTracks, testConfig } from './testUtils';
import type { Declaration, GameMode, GameState, Track } from './types';

const YEARS = [1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 1990];
const TRACKS = makeTracks(YEARS);
const INDEX = makeIndex(TRACKS);
const ID = Object.fromEntries(TRACKS.map((t) => [t.id, t.id])) as Record<string, string>;

/** t1990-1 のような ID を取る。 */
function tid(year: number, n = 1): string {
  return ID[`t${year}-${n}`]!;
}

function newGame(mode: GameMode, names: string[], patch: Partial<GameState['config']> = {}) {
  return createGame({
    config: testConfig({ mode, ...patch }),
    playerNames: names,
    trackIds: TRACKS.map((t) => t.id),
    index: INDEX,
  });
}

/** 山札と各プレイヤーのタイムラインを固定して、再現可能な局面を作る。 */
function scenario(opts: {
  mode?: GameMode;
  names?: string[];
  timelines: string[][];
  tokens?: number[];
  current: string;
  config?: Partial<GameState['config']>;
}): GameState {
  const names = opts.names ?? ['A', 'B', 'C'];
  const base = newGame(opts.mode ?? 'original', names, opts.config);
  return {
    ...base,
    players: base.players.map((p, i) => ({
      ...p,
      timeline: opts.timelines[i] ?? [],
      tokens: opts.tokens?.[i] ?? p.tokens,
    })),
    deck: TRACKS.map((t) => t.id).filter((id) => id !== opts.current),
    discard: [],
    turn: { ...base.turn, currentTrackId: opts.current, phase: 'idle' },
  };
}

function run(state: GameState, ...actions: Action[]): GameState {
  return actions.reduce((s, a) => reduce(s, a, INDEX), state);
}

const place = (slotIndex: number): Action => ({ type: 'PLACE_CARD', slotIndex });
const resolveWith = (declaration: Declaration): Action => ({ type: 'RESOLVE', declaration });
const PLAY: Action[] = [{ type: 'START_PLAYBACK' }, { type: 'FINISH_PLAYBACK' }];

// ---------------------------------------------------------------------------

describe('createGame', () => {
  it('各プレイヤーに開始カード1枚と初期トークンを配る', () => {
    const s = newGame('original', ['A', 'B', 'C']);
    expect(s.players).toHaveLength(3);
    for (const p of s.players) {
      expect(p.timeline).toHaveLength(1);
      expect(p.tokens).toBe(2);
    }
    expect(s.turn.phase).toBe('idle');
    expect(s.turn.currentTrackId).not.toBeNull();
  });

  it('モードごとに初期トークンが変わる', () => {
    expect(newGame('pro', ['A', 'B']).players[0]!.tokens).toBe(5);
    expect(newGame('expert', ['A', 'B']).players[0]!.tokens).toBe(3);
  });

  it('協力モードは共有タイムラインと共有トークンを使う', () => {
    const s = newGame('coop', ['A', 'B']);
    expect(s.sharedTimeline).toHaveLength(1);
    expect(s.sharedTokens).toBe(5);
    expect(s.players.every((p) => p.timeline.length === 0 && p.tokens === 0)).toBe(true);
    expect(activeTimeline(s)).toBe(s.sharedTimeline);
  });

  it('トークン無しオプションでは0枚配る', () => {
    const s = newGame('original', ['A', 'B'], { tokensEnabled: false });
    expect(s.players.every((p) => p.tokens === 0)).toBe(true);
  });

  it('同じシードなら同じ山札になる', () => {
    const a = newGame('original', ['A', 'B'], { seed: 42 });
    const b = newGame('original', ['A', 'B'], { seed: 42 });
    expect(a.deck).toEqual(b.deck);
    const c = newGame('original', ['A', 'B'], { seed: 43 });
    expect(c.deck).not.toEqual(a.deck);
  });

  it('曲が足りなければ例外', () => {
    expect(() =>
      createGame({
        config: testConfig(),
        playerNames: ['A', 'B', 'C'],
        trackIds: [tid(1970), tid(1975)],
        index: INDEX,
      }),
    ).toThrow(/曲が足りません/);
  });
});

describe('フェーズ遷移', () => {
  it('idle → playing → placing → revealing → resolved → idle', () => {
    let s = scenario({ timelines: [[tid(1980)], [tid(1990)], [tid(2000)]], current: tid(1985) });
    expect(s.turn.phase).toBe('idle');
    s = run(s, { type: 'START_PLAYBACK' });
    expect(s.turn.phase).toBe('playing');
    s = run(s, { type: 'FINISH_PLAYBACK' });
    expect(s.turn.phase).toBe('placing');
    s = run(s, place(1));
    // 他プレイヤーがトークンを持つので steal_window に入る
    expect(s.turn.phase).toBe('steal_window');
    s = run(s, { type: 'CLOSE_STEAL_WINDOW' });
    expect(s.turn.phase).toBe('revealing');
    s = run(s, resolveWith(NO_DECLARATION));
    expect(s.turn.phase).toBe('resolved');
    s = run(s, { type: 'NEXT_TURN' });
    expect(s.turn.phase).toBe('idle');
    expect(s.turn.activePlayerIndex).toBe(1);
  });

  it('スティール不可の設定なら placing から直接 revealing へ', () => {
    let s = scenario({
      timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
      current: tid(1985),
      config: { stealEnabled: false },
    });
    expect(canAnyoneSteal(s)).toBe(false);
    s = run(s, ...PLAY, place(1));
    expect(s.turn.phase).toBe('revealing');
  });

  it('他プレイヤーが全員トークン0ならスティール窓は開かない', () => {
    const s = scenario({
      timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
      tokens: [2, 0, 0],
      current: tid(1985),
    });
    expect(canAnyoneSteal(s)).toBe(false);
    expect(run(s, ...PLAY, place(1)).turn.phase).toBe('revealing');
  });

  it('フェーズ外のアクションは無視される', () => {
    const s = scenario({ timelines: [[tid(1980)], [tid(1990)], [tid(2000)]], current: tid(1985) });
    expect(run(s, place(0))).toBe(s);
    expect(run(s, resolveWith(NO_DECLARATION))).toBe(s);
    expect(run(s, { type: 'FINISH_PLAYBACK' })).toBe(s);
  });
});

describe('配置の判定と決着', () => {
  it('正解ならカードを獲得しタイムラインに残る', () => {
    let s = scenario({
      timelines: [[tid(1980), tid(2000)], [tid(1990)], [tid(2010)]],
      current: tid(1990),
      config: { stealEnabled: false },
    });
    s = run(s, ...PLAY, place(1), resolveWith(NO_DECLARATION));
    expect(s.outcome?.placementCorrect).toBe(true);
    expect(s.outcome?.awardedTo).toBe('p1');
    expect(s.players[0]!.timeline).toEqual([tid(1980), tid(1990), tid(2000)]);
    expect(s.discard).toHaveLength(0);
  });

  it('不正解なら捨て札', () => {
    let s = scenario({
      timelines: [[tid(1980), tid(2000)], [tid(1990)], [tid(2010)]],
      current: tid(1990),
      config: { stealEnabled: false },
    });
    s = run(s, ...PLAY, place(2), resolveWith(NO_DECLARATION));
    expect(s.outcome?.placementCorrect).toBe(false);
    expect(s.outcome?.awardedTo).toBeNull();
    expect(s.players[0]!.timeline).toEqual([tid(1980), tid(2000)]);
    expect(s.discard).toEqual([tid(1990)]);
  });

  it('同じ年ならどちらの位置でも正解になる', () => {
    const timelines = [[tid(1980), tid(1990), tid(2000)], [tid(1970)], [tid(2010)]];
    for (const slot of [1, 2]) {
      const s = run(
        scenario({ timelines, current: tid(1990, 2), config: { stealEnabled: false } }),
        ...PLAY,
        place(slot),
        resolveWith(NO_DECLARATION),
      );
      expect(s.outcome?.placementCorrect).toBe(true);
      expect(s.outcome?.correctSlots).toEqual([1, 2]);
    }
  });

  it('範囲外のスロットは無視される', () => {
    const s = run(
      scenario({ timelines: [[tid(1980)], [tid(1990)], [tid(2000)]], current: tid(1985) }),
      ...PLAY,
    );
    expect(run(s, place(5)).turn.phase).toBe('placing');
    expect(run(s, place(-1)).turn.phase).toBe('placing');
  });
});

describe('トークンの獲得（Original）', () => {
  it('曲名とアーティスト名を両方正解すれば1枚もらえる', () => {
    let s = scenario({
      timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
      tokens: [2, 2, 2],
      current: tid(1985),
      config: { stealEnabled: false },
    });
    s = run(s, ...PLAY, place(1), resolveWith({ title: true, artist: true, year: false }));
    expect(s.players[0]!.tokens).toBe(3);
    expect(s.outcome?.tokensGained).toBe(1);
  });

  it('配置を間違えてもトークンはもらえる', () => {
    let s = scenario({
      timelines: [[tid(1980), tid(2000)], [tid(1990)], [tid(2010)]],
      tokens: [2, 2, 2],
      current: tid(1990),
      config: { stealEnabled: false },
    });
    s = run(s, ...PLAY, place(2), resolveWith(FULL_DECLARATION));
    expect(s.outcome?.placementCorrect).toBe(false);
    expect(s.players[0]!.tokens).toBe(3);
  });

  it('片方だけの正解ではもらえない', () => {
    const s = run(
      scenario({
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        tokens: [2, 2, 2],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith({ title: true, artist: false, year: true }),
    );
    expect(s.players[0]!.tokens).toBe(2);
  });

  it('上限5枚を超えない', () => {
    const s = run(
      scenario({
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        tokens: [5, 2, 2],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith(FULL_DECLARATION),
    );
    expect(s.players[0]!.tokens).toBe(5);
    expect(s.outcome?.tokensGained).toBe(0);
  });

  it('Pro / Expert ではトークンを獲得できない', () => {
    for (const mode of ['pro', 'expert'] as const) {
      const before = newGame(mode, ['A', 'B']).players[0]!.tokens;
      const s = run(
        scenario({
          mode,
          names: ['A', 'B', 'C'],
          timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
          current: tid(1985),
          config: { stealEnabled: false },
        }),
        ...PLAY,
        place(1),
        resolveWith(FULL_DECLARATION),
      );
      expect(s.players[0]!.tokens).toBe(before);
    }
  });
});

describe('Pro / Expert の申告条件', () => {
  it('Pro: 配置が正解でも曲名＋アーティストを言えなければカードを失う', () => {
    const s = run(
      scenario({
        mode: 'pro',
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith({ title: true, artist: false, year: true }),
    );
    expect(s.outcome?.placementCorrect).toBe(true);
    expect(s.outcome?.failedClaim).toBe(true);
    expect(s.outcome?.awardedTo).toBeNull();
    expect(s.players[0]!.timeline).toEqual([tid(1980)]);
    expect(s.discard).toEqual([tid(1985)]);
  });

  it('Pro: 年を言えなくてもカードは獲得できる', () => {
    const s = run(
      scenario({
        mode: 'pro',
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith({ title: true, artist: true, year: false }),
    );
    expect(s.outcome?.awardedTo).toBe('p1');
  });

  it('Expert: 年も言えないとカードを失う', () => {
    const s = run(
      scenario({
        mode: 'expert',
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith({ title: true, artist: true, year: false }),
    );
    expect(s.outcome?.failedClaim).toBe(true);
    expect(s.players[0]!.timeline).toEqual([tid(1980)]);
  });
});

describe('スティール（HITSTER!宣言）', () => {
  const base = {
    timelines: [[tid(1980), tid(2000)], [tid(1970)], [tid(2010)]],
    tokens: [2, 2, 2],
    current: tid(1990), // 正解スロットは 1
  };

  it('手番プレイヤーが外し、正解位置に賭けたプレイヤーがカードを奪う', () => {
    let s = run(scenario(base), ...PLAY, place(2));
    expect(s.turn.phase).toBe('steal_window');
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 1 },
      { type: 'CLOSE_STEAL_WINDOW' },
      resolveWith(NO_DECLARATION),
    );
    expect(s.outcome?.stolenBy).toBe('p2');
    expect(s.players[1]!.timeline).toEqual([tid(1970), tid(1990)]);
    expect(s.players[1]!.tokens).toBe(1); // 賭けたトークンは没収される
    expect(s.players[0]!.timeline).toEqual([tid(1980), tid(2000)]);
  });

  it('手番プレイヤーが正解ならスティールは失敗し、賭けたトークンは全て没収', () => {
    let s = run(scenario(base), ...PLAY, place(1));
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 0 },
      { type: 'DECLARE_STEAL', playerId: 'p3', slotIndex: 2 },
      { type: 'CLOSE_STEAL_WINDOW' },
      resolveWith(NO_DECLARATION),
    );
    expect(s.outcome?.awardedTo).toBe('p1');
    expect(s.outcome?.tokensForfeited).toBe(2);
    expect(s.players[1]!.tokens).toBe(1);
    expect(s.players[2]!.tokens).toBe(1);
  });

  it('誰も正解位置に賭けていなければ捨て札、トークンは没収', () => {
    let s = run(scenario(base), ...PLAY, place(2));
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 0 },
      { type: 'CLOSE_STEAL_WINDOW' },
      resolveWith(NO_DECLARATION),
    );
    expect(s.outcome?.stolenBy).toBeNull();
    expect(s.discard).toEqual([tid(1990)]);
    expect(s.players[1]!.tokens).toBe(1);
  });

  it('同じスロットには2人置けない（先着優先・後着はトークンを失わない）', () => {
    let s = run(scenario(base), ...PLAY, place(2));
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 1 },
      { type: 'DECLARE_STEAL', playerId: 'p3', slotIndex: 1 },
      { type: 'CLOSE_STEAL_WINDOW' },
      resolveWith(NO_DECLARATION),
    );
    expect(s.outcome?.stolenBy).toBe('p2');
    expect(s.outcome?.tokensForfeited).toBe(1);
    expect(s.players[2]!.tokens).toBe(2); // 置けなかったので消費しない
  });

  it('手番プレイヤーと同じスロットは指定できない', () => {
    const s = run(scenario(base), ...PLAY, place(2));
    expect(run(s, { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 2 }).turn.steals).toHaveLength(
      0,
    );
  });

  it('手番プレイヤー自身は宣言できない / トークン不足も不可 / 二重宣言も不可', () => {
    const s = run(scenario({ ...base, tokens: [2, 0, 2] }), ...PLAY, place(2));
    expect(run(s, { type: 'DECLARE_STEAL', playerId: 'p1', slotIndex: 0 }).turn.steals).toHaveLength(0);
    expect(run(s, { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 0 }).turn.steals).toHaveLength(0);
    const twice = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p3', slotIndex: 0 },
      { type: 'DECLARE_STEAL', playerId: 'p3', slotIndex: 1 },
    );
    expect(twice.turn.steals).toHaveLength(1);
  });

  it('宣言を取り下げられる', () => {
    let s = run(scenario(base), ...PLAY, place(2));
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 0 },
      { type: 'DECLARE_STEAL', playerId: 'p3', slotIndex: 1 },
      { type: 'WITHDRAW_STEAL', playerId: 'p2' },
    );
    expect(s.turn.steals).toEqual([{ playerId: 'p3', slotIndex: 1, order: 1 }]);
  });

  it('Pro ではスティール側も申告条件を満たす必要がある', () => {
    let s = run(scenario({ ...base, mode: 'pro', tokens: [5, 5, 5] }), ...PLAY, place(2));
    s = run(
      s,
      { type: 'DECLARE_STEAL', playerId: 'p2', slotIndex: 1 },
      { type: 'CLOSE_STEAL_WINDOW' },
    );
    expect(prospectiveRecipient(s, INDEX)?.id).toBe('p2');
    const failed = run(s, resolveWith({ title: false, artist: false, year: false }));
    expect(failed.outcome?.failedClaim).toBe(true);
    expect(failed.players[1]!.timeline).toEqual([tid(1970)]);
    const ok = run(s, resolveWith(FULL_DECLARATION));
    expect(ok.players[1]!.timeline).toEqual([tid(1970), tid(1990)]);
  });
});

describe('トークンの使用', () => {
  it('スキップは1枚消費してカードを捨て、次の曲を引く', () => {
    const s0 = scenario({
      timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
      tokens: [2, 2, 2],
      current: tid(1985),
    });
    const s = run(s0, { type: 'SKIP_TRACK' });
    expect(s.players[0]!.tokens).toBe(1);
    expect(s.discard).toEqual([tid(1985)]);
    expect(s.turn.currentTrackId).not.toBe(tid(1985));
    expect(s.turn.phase).toBe('idle');
  });

  it('再生中でもスキップできる', () => {
    const s = run(
      scenario({
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        tokens: [2, 2, 2],
        current: tid(1985),
      }),
      { type: 'START_PLAYBACK' },
      { type: 'SKIP_TRACK' },
    );
    expect(s.players[0]!.tokens).toBe(1);
  });

  it('トークン不足ならスキップできない', () => {
    const s0 = scenario({
      timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
      tokens: [0, 2, 2],
      current: tid(1985),
    });
    expect(run(s0, { type: 'SKIP_TRACK' })).toBe(s0);
  });

  it('トークン3枚で山札の一番上を無条件に獲得できる', () => {
    const s0 = scenario({
      timelines: [[tid(1980)], [tid(1970), tid(2000)], [tid(2010)]],
      tokens: [2, 3, 2],
      current: tid(1985),
    });
    const s = run(s0, { type: 'CLAIM_FREE_CARD', playerId: 'p2' });
    expect(s.players[1]!.tokens).toBe(0);
    expect(s.players[1]!.timeline).toEqual([tid(1970), tid(1985), tid(2000)]);
    expect(s.turn.currentTrackId).not.toBe(tid(1985));
    expect(s.turn.phase).toBe('idle');
  });

  it('曲が流れ始めたら無条件獲得は宣言できない', () => {
    const s0 = run(
      scenario({
        timelines: [[tid(1980)], [tid(1970)], [tid(2010)]],
        tokens: [2, 3, 2],
        current: tid(1985),
      }),
      { type: 'START_PLAYBACK' },
    );
    expect(run(s0, { type: 'CLAIM_FREE_CARD', playerId: 'p2' })).toBe(s0);
  });

  it('トークンが3枚未満なら無条件獲得できない', () => {
    const s0 = scenario({
      timelines: [[tid(1980)], [tid(1970)], [tid(2010)]],
      tokens: [2, 2, 2],
      current: tid(1985),
    });
    expect(run(s0, { type: 'CLAIM_FREE_CARD', playerId: 'p2' })).toBe(s0);
  });
});

describe('協力モード', () => {
  const coopBase = {
    mode: 'coop' as const,
    timelines: [[], [], []],
    current: tid(1990),
  };

  function coopScenario(sharedTimeline: string[], sharedTokens: number): GameState {
    const s = scenario(coopBase);
    return { ...s, sharedTimeline, sharedTokens };
  }

  it('正解なら共有タイムラインに積まれる', () => {
    let s = coopScenario([tid(1980), tid(2000)], 5);
    s = run(s, ...PLAY, place(1), resolveWith(NO_DECLARATION));
    expect(s.sharedTimeline).toEqual([tid(1980), tid(1990), tid(2000)]);
    expect(s.outcome?.awardedTo).toBe(TEAM_ID);
    expect(s.sharedTokens).toBe(5);
  });

  it('誤配置で共有トークンを1枚失う', () => {
    let s = coopScenario([tid(1980), tid(2000)], 5);
    s = run(s, ...PLAY, place(2), resolveWith(NO_DECLARATION));
    expect(s.sharedTokens).toBe(4);
    expect(s.outcome?.tokensLost).toBe(1);
    expect(s.discard).toEqual([tid(1990)]);
  });

  it('トークンが尽きた状態で誤配置すると敗北', () => {
    let s = coopScenario([tid(1980), tid(2000)], 0);
    s = run(s, ...PLAY, place(2), resolveWith(NO_DECLARATION));
    expect(s.log.at(-1)).toEqual({ t: 'lose', reason: 'outOfTokens' });
    s = run(s, { type: 'NEXT_TURN' });
    expect(s.turn.phase).toBe('finished');
    expect(s.winnerIds).toEqual([]);
  });

  it('目標枚数に届けばチームの勝利', () => {
    const nine = [1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010].map((y) => tid(y));
    let s = coopScenario(nine, 5);
    s = { ...s, config: { ...s.config, targetCards: 10 }, turn: { ...s.turn, currentTrackId: tid(2015) } };
    s = run(s, ...PLAY, place(9), resolveWith(NO_DECLARATION));
    expect(s.winnerIds).toEqual([TEAM_ID]);
    expect(run(s, { type: 'NEXT_TURN' }).turn.phase).toBe('finished');
  });

  it('協力モードではスティール窓が開かない', () => {
    const s = run(coopScenario([tid(1980)], 5), ...PLAY, place(0));
    expect(s.turn.phase).toBe('revealing');
  });
});

describe('勝利判定', () => {
  it('目標枚数に到達したプレイヤーが勝ち、NEXT_TURN で finished になる', () => {
    const nine = [1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010].map((y) => tid(y));
    let s = scenario({
      timelines: [nine, [tid(2020)], [tid(2015)]],
      current: tid(2015),
      config: { stealEnabled: false, targetCards: 10 },
    });
    s = run(s, ...PLAY, place(9), resolveWith(NO_DECLARATION));
    expect(s.winnerIds).toEqual(['p1']);
    expect(s.log.at(-1)).toEqual({ t: 'win', playerIds: ['p1'] });
    s = run(s, { type: 'NEXT_TURN' });
    expect(s.turn.phase).toBe('finished');
  });

  it('無条件獲得で到達しても勝てる', () => {
    const nine = [1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010].map((y) => tid(y));
    const s = run(
      scenario({ timelines: [nine, [tid(2020)], [tid(1970)]], tokens: [3, 2, 2], current: tid(2015) }),
      { type: 'CLAIM_FREE_CARD', playerId: 'p1' },
    );
    expect(s.winnerIds).toEqual(['p1']);
    expect(s.turn.phase).toBe('finished');
  });

  it('山札が尽きたら最長タイムラインの勝ち', () => {
    let s = scenario({
      timelines: [[tid(1980), tid(2000)], [tid(1990)], [tid(2010)]],
      current: tid(1985),
      config: { stealEnabled: false },
    });
    s = { ...s, deck: [] };
    s = run(s, ...PLAY, place(1), resolveWith(NO_DECLARATION), { type: 'NEXT_TURN' });
    expect(s.turn.phase).toBe('finished');
    expect(s.winnerIds).toEqual(['p1']);
  });
});

describe('月精度のパック', () => {
  // 令和パックのように同年の曲が密集する場合、年だけでは当てずっぽうでも当たる。
  // releaseDate に月まで入っていれば順序が確定する。
  const REIWA: Track[] = [
    { id: 'r1', title: 'A', artist: 'X', year: 2023, releaseDate: '2023-01', yearSource: 'manual', yearConfidence: 'high', sources: {} },
    { id: 'r2', title: 'B', artist: 'X', year: 2023, releaseDate: '2023-06', yearSource: 'manual', yearConfidence: 'high', sources: {} },
    { id: 'r3', title: 'C', artist: 'X', year: 2023, releaseDate: '2023-11', yearSource: 'manual', yearConfidence: 'high', sources: {} },
    { id: 'r4', title: 'D', artist: 'X', year: 2023, yearSource: 'manual', yearConfidence: 'high', sources: {} },
  ];
  const RIDX = makeIndex(REIWA);

  function reiwaGame(timeline: string[], current: string): GameState {
    const base = createGame({
      config: testConfig({ stealEnabled: false }),
      playerNames: ['A', 'B'],
      trackIds: REIWA.map((t) => t.id),
      index: RIDX,
    });
    return {
      ...base,
      players: base.players.map((p, i) => ({ ...p, timeline: i === 0 ? timeline : [] })),
      deck: REIWA.map((t) => t.id).filter((id) => id !== current),
      turn: { ...base.turn, currentTrackId: current, phase: 'idle' },
    };
  }

  const play = (s: GameState, ...a: Action[]) => a.reduce((x, y) => reduce(x, y, RIDX), s);

  it('同じ年でも月が違えば置く位置は1つに決まる', () => {
    const s0 = reiwaGame(['r1', 'r3'], 'r2'); // 1月 と 11月 の間に 6月
    const ok = play(s0, ...PLAY, place(1), resolveWith(NO_DECLARATION));
    expect(ok.outcome?.placementCorrect).toBe(true);
    expect(ok.outcome?.correctSlots).toEqual([1]);

    const ng = play(s0, ...PLAY, place(0), resolveWith(NO_DECLARATION));
    expect(ng.outcome?.placementCorrect).toBe(false);
  });

  it('月の分からない曲は同年のどこに置いても正解になる', () => {
    const s0 = reiwaGame(['r1', 'r3'], 'r4'); // 月不明の2023年
    const s = play(s0, ...PLAY, place(0), resolveWith(NO_DECLARATION));
    expect(s.outcome?.correctSlots).toEqual([0, 1, 2]);
    expect(s.outcome?.placementCorrect).toBe(true);
  });

  it('月不明の曲が並びに入っていても、月の分かる曲の判定は壊れない', () => {
    // [1月, 月不明, 11月] に 6月 を置く。月不明が緩衝になるので 1〜2 が正解。
    const s0 = reiwaGame(['r1', 'r4', 'r3'], 'r2');
    const s = play(s0, ...PLAY, place(1), resolveWith(NO_DECLARATION));
    expect(s.outcome?.correctSlots).toEqual([1, 2]);
    expect(s.outcome?.placementCorrect).toBe(true);
  });
});

describe('ログ', () => {
  it('1手番の流れが記録される', () => {
    const s = run(
      scenario({
        timelines: [[tid(1980)], [tid(1990)], [tid(2000)]],
        current: tid(1985),
        config: { stealEnabled: false },
      }),
      ...PLAY,
      place(1),
      resolveWith(NO_DECLARATION),
    );
    const kinds = s.log.map((e) => e.t);
    expect(kinds).toContain('setup');
    expect(kinds).toContain('place');
    expect(kinds).toContain('resolve');
  });
});
