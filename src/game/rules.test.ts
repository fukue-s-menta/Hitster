import { describe, expect, it } from 'vitest';
import {
  MAX_TOKENS,
  correctSlots,
  earnsToken,
  insertAt,
  insertSorted,
  isPlacementCorrect,
  modeRules,
  needsDeclaration,
  playableWith,
  resolveStealDeclarations,
  satisfiesClaim,
  stealWinner,
  yearsOf,
} from './rules';
import { makeIndex, makeTracks } from './testUtils';
import type { Track } from './types';

describe('isPlacementCorrect', () => {
  it('空のタイムラインはスロット0のみ正解', () => {
    expect(isPlacementCorrect([], 0, 1990)).toBe(true);
    expect(isPlacementCorrect([], 1, 1990)).toBe(false);
    expect(isPlacementCorrect([], -1, 1990)).toBe(false);
  });

  it('先頭・末尾・間を正しく判定する', () => {
    const Y = [1980, 1990, 2000];
    expect(isPlacementCorrect(Y, 0, 1970)).toBe(true);
    expect(isPlacementCorrect(Y, 0, 1985)).toBe(false);
    expect(isPlacementCorrect(Y, 1, 1985)).toBe(true);
    expect(isPlacementCorrect(Y, 2, 1985)).toBe(false);
    expect(isPlacementCorrect(Y, 3, 2010)).toBe(true);
    expect(isPlacementCorrect(Y, 3, 1995)).toBe(false);
  });

  it('境界の等号を含む（同年はどの順でもよい）', () => {
    const Y = [1980, 1990, 2000];
    // 1990 は 1980 の後ろ（スロット1）でも 1990 の後ろ（スロット2）でも正解
    expect(isPlacementCorrect(Y, 1, 1990)).toBe(true);
    expect(isPlacementCorrect(Y, 2, 1990)).toBe(true);
    expect(isPlacementCorrect(Y, 0, 1990)).toBe(false);
    expect(isPlacementCorrect(Y, 3, 1990)).toBe(false);
  });

  it('同年カードが連続していても全ての間が正解になる', () => {
    const Y = [1980, 1990, 1990, 1990, 2000];
    expect(correctSlots(Y, 1990)).toEqual([1, 2, 3, 4]);
  });
});

describe('correctSlots', () => {
  it('通常は1つだけ正解', () => {
    expect(correctSlots([1980, 2000], 1990)).toEqual([1]);
  });
  it('同年が1つあれば2スロットが正解', () => {
    expect(correctSlots([1980, 1990, 2000], 1990)).toEqual([1, 2]);
  });
  it('先頭より古い年は0のみ', () => {
    expect(correctSlots([1980, 2000], 1970)).toEqual([0]);
  });
  it('空タイムラインは常に[0]', () => {
    expect(correctSlots([], 1999)).toEqual([0]);
  });
});

describe('insertSorted / insertAt / yearsOf', () => {
  const tracks = makeTracks([1980, 1990, 2000, 1990]);
  const index = makeIndex(tracks);
  const ids = tracks.map((t) => t.id);

  it('昇順を保って挿入する', () => {
    const tl = [ids[0]!, ids[2]!]; // 1980, 2000
    const next = insertSorted(tl, ids[1]!, index); // 1990
    expect(yearsOf(next, index)).toEqual([1980, 1990, 2000]);
  });

  it('同年は後ろ側に入る', () => {
    const tl = [ids[0]!, ids[1]!, ids[2]!]; // 1980,1990,2000
    const next = insertSorted(tl, ids[3]!, index); // 1990 (2枚目)
    expect(next[2]).toBe(ids[3]);
    expect(yearsOf(next, index)).toEqual([1980, 1990, 1990, 2000]);
  });

  it('insertAt は指定位置に入れる', () => {
    expect(insertAt(['a', 'b'], 'x', 0)).toEqual(['x', 'a', 'b']);
    expect(insertAt(['a', 'b'], 'x', 2)).toEqual(['a', 'b', 'x']);
  });

  it('未知のIDは例外', () => {
    expect(() => yearsOf(['nope'], index)).toThrow(/unknown track id/);
  });
});

describe('resolveStealDeclarations', () => {
  it('同一スロットは先着のみ有効、後着は却下（トークン未消費）', () => {
    const { accepted, rejected } = resolveStealDeclarations([
      { playerId: 'p2', slotIndex: 1, order: 1 },
      { playerId: 'p3', slotIndex: 1, order: 2 },
      { playerId: 'p4', slotIndex: 2, order: 3 },
    ]);
    expect(accepted.map((s) => s.playerId)).toEqual(['p2', 'p4']);
    expect(rejected.map((s) => s.playerId)).toEqual(['p3']);
  });

  it('宣言順が前後していても order でソートされる', () => {
    const { accepted } = resolveStealDeclarations([
      { playerId: 'p3', slotIndex: 1, order: 2 },
      { playerId: 'p2', slotIndex: 1, order: 1 },
    ]);
    expect(accepted).toHaveLength(1);
    expect(accepted[0]!.playerId).toBe('p2');
  });
});

describe('stealWinner', () => {
  const decls = [
    { playerId: 'p2', slotIndex: 3, order: 1 },
    { playerId: 'p3', slotIndex: 1, order: 2 },
  ];
  it('正解スロットに置いた最先着が奪う', () => {
    expect(stealWinner(decls, [1])?.playerId).toBe('p3');
  });
  it('同年で複数正解のとき、宣言が早い方が勝つ', () => {
    expect(stealWinner(decls, [1, 3])?.playerId).toBe('p2');
  });
  it('誰も当たっていなければ null', () => {
    expect(stealWinner(decls, [0])).toBeNull();
  });
});

describe('モードごとのルール', () => {
  it('初期トークンとトークン獲得可否', () => {
    expect(modeRules('original')).toMatchObject({ initialTokens: 2, canEarnTokens: true });
    expect(modeRules('pro')).toMatchObject({ initialTokens: 5, canEarnTokens: false });
    expect(modeRules('expert')).toMatchObject({ initialTokens: 3, canEarnTokens: false });
    expect(modeRules('coop')).toMatchObject({ initialTokens: 5, cooperative: true });
  });

  it('Original はカード獲得に申告不要', () => {
    expect(satisfiesClaim('original', { title: false, artist: false, year: false })).toBe(true);
  });

  it('Pro は曲名＋アーティスト名が必要（年は不要）', () => {
    expect(satisfiesClaim('pro', { title: true, artist: true, year: false })).toBe(true);
    expect(satisfiesClaim('pro', { title: true, artist: false, year: true })).toBe(false);
  });

  it('Expert は年も必要', () => {
    expect(satisfiesClaim('expert', { title: true, artist: true, year: false })).toBe(false);
    expect(satisfiesClaim('expert', { title: true, artist: true, year: true })).toBe(true);
  });

  it('トークン獲得は Original のみ、曲名＋アーティスト名の正答で1枚', () => {
    expect(earnsToken('original', { title: true, artist: true, year: false })).toBe(true);
    expect(earnsToken('original', { title: true, artist: false, year: false })).toBe(false);
    expect(earnsToken('pro', { title: true, artist: true, year: true })).toBe(false);
    expect(earnsToken('coop', { title: true, artist: true, year: true })).toBe(false);
  });

  it('申告画面が必要なモード', () => {
    expect(needsDeclaration('original')).toBe(true);
    expect(needsDeclaration('pro')).toBe(true);
    expect(needsDeclaration('expert')).toBe(true);
    expect(needsDeclaration('coop')).toBe(false);
  });

  it('トークン上限は5', () => {
    expect(MAX_TOKENS).toBe(5);
  });
});

describe('playableWith', () => {
  const base: Track = {
    id: 'x',
    title: 't',
    artist: 'a',
    year: 2000,
    yearSource: 'manual',
    yearConfidence: 'high',
    sources: {},
  };

  it('manual は常に再生可能とみなす', () => {
    expect(playableWith(base, 'manual')).toBe(true);
  });
  it('preview はプレビューURLが必要', () => {
    expect(playableWith(base, 'preview')).toBe(false);
    expect(
      playableWith(
        { ...base, sources: { preview: { url: 'u', durationSec: 30, provider: 'itunes' } } },
        'preview',
      ),
    ).toBe(true);
  });
  it('youtube は videoId が必要', () => {
    expect(playableWith({ ...base, sources: { youtube: { videoId: 'v' } } }, 'youtube')).toBe(true);
    expect(playableWith(base, 'youtube')).toBe(false);
  });
  it('未知のプロバイダは false', () => {
    expect(playableWith(base, 'amazonMusic')).toBe(false);
  });
});
