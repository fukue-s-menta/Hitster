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
  spanOf,
  spansOf,
  stealWinner,
  formatRelease,
  secondClaim,
} from './rules';
import { makeIndex, makeTracks, ym, yr, yrs } from './testUtils';
import type { Track } from './types';

describe('isPlacementCorrect（年精度）', () => {
  it('空のタイムラインはスロット0のみ正解', () => {
    expect(isPlacementCorrect([], 0, yr(1990))).toBe(true);
    expect(isPlacementCorrect([], 1, yr(1990))).toBe(false);
    expect(isPlacementCorrect([], -1, yr(1990))).toBe(false);
  });

  it('先頭・末尾・間を正しく判定する', () => {
    const Y = yrs(1980, 1990, 2000);
    expect(isPlacementCorrect(Y, 0, yr(1970))).toBe(true);
    expect(isPlacementCorrect(Y, 0, yr(1985))).toBe(false);
    expect(isPlacementCorrect(Y, 1, yr(1985))).toBe(true);
    expect(isPlacementCorrect(Y, 2, yr(1985))).toBe(false);
    expect(isPlacementCorrect(Y, 3, yr(2010))).toBe(true);
    expect(isPlacementCorrect(Y, 3, yr(1995))).toBe(false);
  });

  it('同じ年はどの順でもよい', () => {
    const Y = yrs(1980, 1990, 2000);
    expect(isPlacementCorrect(Y, 1, yr(1990))).toBe(true);
    expect(isPlacementCorrect(Y, 2, yr(1990))).toBe(true);
    expect(isPlacementCorrect(Y, 0, yr(1990))).toBe(false);
    expect(isPlacementCorrect(Y, 3, yr(1990))).toBe(false);
  });

  it('同年カードが連続していても全ての間が正解になる', () => {
    expect(correctSlots(yrs(1980, 1990, 1990, 1990, 2000), yr(1990))).toEqual([1, 2, 3, 4]);
  });
});

describe('isPlacementCorrect（月精度）', () => {
  it('同じ年でも月が分かっていれば順序が確定する', () => {
    const S = [ym(2023, 3), ym(2023, 9)];
    expect(isPlacementCorrect(S, 1, ym(2023, 6))).toBe(true);
    expect(isPlacementCorrect(S, 0, ym(2023, 6))).toBe(false);
    expect(isPlacementCorrect(S, 2, ym(2023, 6))).toBe(false);
  });

  it('同じ年月ならどの順でもよい', () => {
    const S = [ym(2023, 3), ym(2023, 9)];
    expect(correctSlots(S, ym(2023, 3))).toEqual([0, 1]);
  });

  it('年をまたぐ比較も月で正しく効く', () => {
    const S = [ym(2022, 11), ym(2023, 2)];
    expect(isPlacementCorrect(S, 1, ym(2022, 12))).toBe(true);
    expect(isPlacementCorrect(S, 1, ym(2023, 5))).toBe(false);
  });
});

describe('isPlacementCorrect（精度が混ざる場合）', () => {
  // 年しか分からないカードは「その年のどこか」。月の分かるカードとの前後は
  // 決められないので、どちらに置いても正解になる。
  it('年だけのカードと同年の月付きカードは入れ替え自由', () => {
    expect(correctSlots([yr(1985)], ym(1985, 6))).toEqual([0, 1]);
    expect(correctSlots([ym(1985, 6)], yr(1985))).toEqual([0, 1]);
  });

  it('年が違えば精度が混ざっても順序は確定する', () => {
    const S = [yr(1980), ym(1990, 5)];
    expect(isPlacementCorrect(S, 1, yr(1985))).toBe(true);
    expect(isPlacementCorrect(S, 0, yr(1985))).toBe(false);
    expect(isPlacementCorrect(S, 2, yr(1985))).toBe(false);
  });

  it('年だけのカードを挟んだ月付き同士は、その年内で自由になる', () => {
    const S = [ym(2020, 3), yr(2020), ym(2020, 9)];
    // 2020年のどこか、というカードが間にあるので 2020-06 はどこにでも入る
    expect(correctSlots(S, ym(2020, 6))).toEqual([1, 2]);
  });
});

describe('spanOf / formatRelease', () => {
  const base = {
    id: 'x',
    title: 't',
    artist: 'a',
    yearSource: 'manual' as const,
    yearConfidence: 'high' as const,
    sources: {},
  };

  it('年だけならその年の幅を持つ', () => {
    expect(spanOf({ ...base, year: 1985 })).toEqual({ min: 1985 * 12, max: 1985 * 12 + 11 });
  });

  it('月が分かれば幅ゼロ', () => {
    const s = spanOf({ ...base, year: 2023, releaseDate: '2023-04' });
    expect(s).toEqual({ min: 2023 * 12 + 3, max: 2023 * 12 + 3 });
  });

  it('日付まであっても月として扱う', () => {
    expect(spanOf({ ...base, year: 2023, releaseDate: '2023-04-21' })).toEqual(
      spanOf({ ...base, year: 2023, releaseDate: '2023-04' }),
    );
  });

  it('壊れた releaseDate は年だけとして扱う', () => {
    expect(spanOf({ ...base, year: 2023, releaseDate: '2023' })).toEqual(
      spanOf({ ...base, year: 2023 }),
    );
    expect(spanOf({ ...base, year: 2023, releaseDate: '2023-13' })).toEqual(
      spanOf({ ...base, year: 2023 }),
    );
  });

  it('表示は年、または年月', () => {
    expect(formatRelease({ ...base, year: 1985 })).toBe('1985');
    expect(formatRelease({ ...base, year: 2023, releaseDate: '2023-04' })).toBe('2023年4月');
  });
});

describe('correctSlots', () => {
  it('通常は1つだけ正解', () => {
    expect(correctSlots(yrs(1980, 2000), yr(1990))).toEqual([1]);
  });
  it('同年が1つあれば2スロットが正解', () => {
    expect(correctSlots(yrs(1980, 1990, 2000), yr(1990))).toEqual([1, 2]);
  });
  it('先頭より古い年は0のみ', () => {
    expect(correctSlots(yrs(1980, 2000), yr(1970))).toEqual([0]);
  });
  it('空タイムラインは常に[0]', () => {
    expect(correctSlots([], yr(1999))).toEqual([0]);
  });
});

describe('insertSorted / insertAt / spansOf', () => {
  const tracks = makeTracks([1980, 1990, 2000, 1990]);
  const index = makeIndex(tracks);
  const ids = tracks.map((t) => t.id);

  it('昇順を保って挿入する', () => {
    const tl = [ids[0]!, ids[2]!]; // 1980, 2000
    const next = insertSorted(tl, ids[1]!, index); // 1990
    expect(spansOf(next, index)).toEqual(yrs(1980, 1990, 2000));
  });

  it('同年は後ろ側に入る', () => {
    const tl = [ids[0]!, ids[1]!, ids[2]!]; // 1980,1990,2000
    const next = insertSorted(tl, ids[3]!, index); // 1990 (2枚目)
    expect(next[2]).toBe(ids[3]);
    expect(spansOf(next, index)).toEqual(yrs(1980, 1990, 1990, 2000));
  });

  it('insertAt は指定位置に入れる', () => {
    expect(insertAt(['a', 'b'], 'x', 0)).toEqual(['x', 'a', 'b']);
    expect(insertAt(['a', 'b'], 'x', 2)).toEqual(['a', 'b', 'x']);
  });

  it('未知のIDは例外', () => {
    expect(() => spansOf(['nope'], index)).toThrow(/unknown track id/);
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

describe('secondClaim', () => {
  const base = {
    id: 'x',
    year: 1995,
    yearSource: 'manual' as const,
    yearConfidence: 'high' as const,
    sources: {},
  };

  // アニソンでアーティスト名を当てるのは、当てにくいわりに盛り上がらない
  it('作品名があれば作品名を訊く', () => {
    expect(
      secondClaim({ ...base, title: '残酷な天使のテーゼ', artist: '高橋洋子', work: '新世紀エヴァンゲリオン' }),
    ).toEqual({ key: 'work', label: '作品名', value: '新世紀エヴァンゲリオン' });
  });

  it('作品名が無ければアーティスト名を訊く', () => {
    expect(secondClaim({ ...base, title: 'そばかす', artist: 'JUDY AND MARY' })).toEqual({
      key: 'artist',
      label: 'アーティスト名',
      value: 'JUDY AND MARY',
    });
  });

  // 「鉄腕アトム」のように曲名がそのまま作品名だと、当てる要素にならない
  it('曲名と作品名が同じならアーティスト名に倒す', () => {
    expect(
      secondClaim({ ...base, title: '鉄腕アトム', artist: '上高田少年合唱団', work: '鉄腕アトム' }).key,
    ).toBe('artist');
  });

  it('空白だけの作品名は無視する', () => {
    expect(secondClaim({ ...base, title: 'A', artist: 'B', work: '  ' }).key).toBe('artist');
  });
});
