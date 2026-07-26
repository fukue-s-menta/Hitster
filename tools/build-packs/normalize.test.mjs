import { describe, expect, it } from 'vitest';
import {
  bestMatch,
  buildPack,
  checkMonth,
  decadeHistogram,
  packHue,
  normalizeKey,
  parseCsv,
  parseSeedCsv,
  pickYear,
  similarity,
  sortTracks,
  yearOf,
} from './normalize.mjs';

describe('parseCsv', () => {
  it('引用符つきフィールドとカンマを扱える', () => {
    expect(parseCsv('a,b\n"x,1","y""z"')).toEqual([
      ['a', 'b'],
      ['x,1', 'y"z'],
    ]);
  });
  it('CRLF と BOM を吸収する', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('parseSeedCsv', () => {
  const csv = [
    '# name: テスト',
    'title,artist,year,tags',
    '林檎の唄,テスト歌手,1985,showa|jpop',
    ',空,1999,',
    '"愛は、勝つ",KAN,1990,',
  ].join('\n');

  it('ヘッダとコメントを解釈する', () => {
    const seeds = parseSeedCsv(csv);
    expect(seeds).toHaveLength(2);
    expect(seeds[0]).toMatchObject({ title: '林檎の唄', artist: 'テスト歌手', year: 1985 });
    expect(seeds[0].tags).toEqual(['showa', 'jpop']);
  });

  it('title か artist が空の行は捨てる', () => {
    expect(parseSeedCsv(csv).map((s) => s.title)).toEqual(['林檎の唄', '愛は、勝つ']);
  });

  it('year 列が無くても読める', () => {
    const seeds = parseSeedCsv('title,artist\nA,B');
    expect(seeds[0].year).toBeNull();
    expect(seeds[0].yearHint).toBeNull();
  });

  it('yearHint 列を読む', () => {
    const seeds = parseSeedCsv('title,artist,year,yearHint\nA,B,,2003\nC,D,,むり');
    expect(seeds[0]).toMatchObject({ year: null, yearHint: 2003 });
    expect(seeds[1].yearHint).toBeNull();
  });

  it('必須列が無ければ例外', () => {
    expect(() => parseSeedCsv('song,who\nA,B')).toThrow(/title \/ artist/);
  });

  it('work 列を読む', () => {
    const seeds = parseSeedCsv('title,artist,work\n残酷な天使のテーゼ,高橋洋子,新世紀エヴァンゲリオン');
    expect(seeds[0].work).toBe('新世紀エヴァンゲリオン');
  });

  // 改行が1つ抜けて2曲が1行に混ざると、片方が丸ごと消えたうえ列がずれるのに
  // 値としては読めてしまう。実際にそれで1曲が4コミットのあいだ失われた。
  it('列数がヘッダと違う行があれば例外', () => {
    const csv = 'title,artist,year,tags\nTouch off,UVERworld,2019,anime|10sエイトマン,克美しげる,1963,anime|60s';
    expect(() => parseSeedCsv(csv)).toThrow(/2行目: 列が 7 個/);
  });
});

describe('normalizeKey', () => {
  it('全角・大文字小文字・記号を吸収する', () => {
    expect(normalizeKey('ＴＲＵＥ　ＬＯＶＥ')).toBe(normalizeKey('true love'));
    expect(normalizeKey('ま・回・転')).toBe(normalizeKey('ま回転'));
  });
  it('feat. 表記を落とす', () => {
    expect(normalizeKey('Song (feat. Someone)')).toBe(normalizeKey('Song'));
    expect(normalizeKey('Song [ft. X]')).toBe(normalizeKey('Song'));
  });
  it('リマスター表記を落とす', () => {
    expect(normalizeKey('Song - Remastered 2011')).toBe(normalizeKey('Song'));
  });
});

describe('similarity / bestMatch', () => {
  it('完全一致は1', () => {
    expect(similarity('LOVE PHANTOM', 'love phantom')).toBe(1);
  });
  it('無関係な文字列は低い', () => {
    expect(similarity('LOVE PHANTOM', 'さくら')).toBeLessThan(0.3);
  });
  it('表記ゆれを吸収して候補を選ぶ', () => {
    const seed = { title: 'TRUE LOVE', artist: '藤井フミヤ' };
    const m = bestMatch(seed, [
      { title: 'さくら', artist: '森山直太朗' },
      { title: 'TRUE LOVE (Remastered)', artist: '藤井フミヤ' },
    ]);
    expect(m.candidate.artist).toBe('藤井フミヤ');
  });
  it('閾値未満なら null', () => {
    expect(bestMatch({ title: 'A', artist: 'B' }, [{ title: 'まったく別の曲', artist: '別人' }])).toBeNull();
  });
  it('候補が空でも落ちない', () => {
    expect(bestMatch({ title: 'A', artist: 'B' }, [])).toBeNull();
  });
});

describe('pickYear', () => {
  it('overrides が最優先', () => {
    const r = pickYear({ override: 1975, wikipediaYear: 2011, singleYear: 2011 });
    expect(r).toMatchObject({ year: 1975, yearSource: 'manual', yearConfidence: 'high' });
  });

  // 人が書いた年 > 自動取得。実測でどのソースも100%ではなかったため、
  // 自動取得が人手の年を覆すことはない。
  it('シードの年は自動取得より優先される', () => {
    const r = pickYear({ seedYear: 1983, wikipediaYear: 1984, singleYear: 2022 });
    expect(r).toMatchObject({ year: 1983, yearSource: 'manual', yearConfidence: 'high' });
  });

  it('シードと食い違ったソースは名前つきで警告する', () => {
    const w = pickYear({ seedYear: 1983, wikipediaYear: 1984, singleYear: 2022 }).warnings.join();
    expect(w).toMatch(/Wikipedia は 1984。要確認/);
    expect(w).toMatch(/MusicBrainz シングル は 2022 で \+39 年。別録音・ベスト盤/);
  });

  it('シードと一致すれば警告は出ない', () => {
    expect(pickYear({ seedYear: 1990, wikipediaYear: 1990, singleYear: 1990 }).warnings).toEqual([]);
  });

  // 実測の要点: 両方が答えて一致した24曲は全て正解だった
  it('2ソースが一致すれば high で採用する', () => {
    const r = pickYear({ wikipediaYear: 1978, singleYear: 1978 });
    expect(r).toMatchObject({ year: 1978, yearSource: 'wikipedia', yearConfidence: 'high' });
    expect(r.warnings).toEqual([]);
  });

  // 食い違った3曲は必ずどちらかが誤りだった。機械には選べないので採用しない
  it('2ソースが食い違えば採用せず、両方の年を添えて人に回す', () => {
    const r = pickYear({ wikipediaYear: 2007, singleYear: 1989 });
    expect(r.year).toBeNull();
    expect(r.warnings.join()).toMatch(/Wikipedia は 2007、MusicBrainz シングルは 1989 で食い違う/);
    expect(r.warnings.join()).toMatch(/overrides\.json/);
  });

  it('片方しか答えなければ medium で採用する', () => {
    expect(pickYear({ wikipediaYear: 1979 })).toMatchObject({
      year: 1979,
      yearSource: 'wikipedia',
      yearConfidence: 'medium',
    });
    expect(pickYear({ singleYear: 1984 })).toMatchObject({
      year: 1984,
      yearSource: 'musicbrainz',
      yearConfidence: 'medium',
    });
  });

  // レコーディング検索はアニソンで完全一致57.4%。年の決定には使わない
  it('レコーディングと iTunes は年の決定に使わず、参考値として警告に出す', () => {
    const r = pickYear({ recordingYear: 2003, itunesYear: 2011 });
    expect(r.year).toBeNull();
    expect(r.warnings.join()).toMatch(/MusicBrainz レコーディングは 2003、iTunes は 2011/);
    expect(r.warnings.join()).toMatch(/原盤とは限らない/);
  });

  it('それらがあっても、決定に使うソースが1つあればそちらを採る', () => {
    expect(pickYear({ wikipediaYear: 1979, recordingYear: 2003, itunesYear: 2011 }).year).toBe(1979);
  });

  it('何も無ければ null', () => {
    expect(pickYear({}).year).toBeNull();
  });

  // yearHint は「この年のチャートに載っていた」という傍証。年間チャートは
  // 前年12月発売の曲を翌年に押し上げるので、窓は [hint-1, hint]。
  describe('yearHint', () => {
    it('窓の外の候補は使わない', () => {
      const r = pickYear({ yearHint: 2003, wikipediaYear: 2003, singleYear: 2011 });
      expect(r).toMatchObject({ year: 2003, yearConfidence: 'medium' });
      expect(r.warnings.join()).toMatch(/MusicBrainz シングル の 2011 は 2003年のチャートと合わない/);
    });

    it('前年の発売は窓に入る', () => {
      expect(pickYear({ yearHint: 2002, wikipediaYear: 2001, singleYear: 2001 })).toMatchObject({
        year: 2001,
        yearConfidence: 'high',
      });
    });

    it('翌年は窓に入らない', () => {
      expect(pickYear({ yearHint: 2002, wikipediaYear: 2003 }).year).toBeNull();
    });

    it('全ての候補が窓の外なら採用しない', () => {
      const r = pickYear({ yearHint: 2005, wikipediaYear: 2018, singleYear: 2020 });
      expect(r.year).toBeNull();
    });

    it('人が書いた年には窓を適用しない', () => {
      const r = pickYear({ seedYear: 1983, yearHint: 2005, wikipediaYear: 1983 });
      expect(r).toMatchObject({ year: 1983, yearConfidence: 'high' });
      expect(r.warnings).toEqual([]);
    });
  });
});

describe('checkMonth', () => {
  it('年が同じで月だけ違えば警告する', () => {
    const w = checkMonth({ seedYear: 2023, seedMonth: 4, itunesDate: '2023-06-01' });
    expect(w.join()).toMatch(/4月 は iTunes の 6月/);
  });
  it('月が一致すれば黙る', () => {
    expect(checkMonth({ seedYear: 2023, seedMonth: 4, itunesDate: '2023-04-12' })).toEqual([]);
  });
  // 年がずれている時点で別の盤を見ているので、月を比べても意味がない
  it('年が違えば月は比べない', () => {
    expect(checkMonth({ seedYear: 2023, seedMonth: 4, itunesDate: '2009-06-01' })).toEqual([]);
  });
  it('月が無い／日付が無ければ何もしない', () => {
    expect(checkMonth({ seedYear: 2023, seedMonth: null, itunesDate: '2023-06-01' })).toEqual([]);
    expect(checkMonth({ seedYear: 2023, seedMonth: 4, itunesDate: null })).toEqual([]);
  });
});

describe('yearOf', () => {
  it('日付から年を取る', () => {
    expect(yearOf('1985-04-24')).toBe(1985);
    expect(yearOf('1985')).toBe(1985);
    expect(yearOf('')).toBeNull();
    expect(yearOf(null)).toBeNull();
  });
});

describe('レポート', () => {
  const tracks = [
    { year: 1985, artist: 'B', title: 'b', sources: {}, yearConfidence: 'high' },
    { year: 1982, artist: 'A', title: 'a', sources: {}, yearConfidence: 'high' },
    { year: 1995, artist: 'C', title: 'c', sources: {}, yearConfidence: 'low' },
  ];

  it('10年刻みで集計する', () => {
    expect(decadeHistogram(tracks)).toEqual([
      { decade: 1980, count: 2 },
      { decade: 1990, count: 1 },
    ]);
  });

  it('年→アーティスト→曲名で安定ソートする', () => {
    expect(sortTracks(tracks).map((t) => t.year)).toEqual([1982, 1985, 1995]);
  });

  it('buildPack が年の範囲を計算する', () => {
    const pack = buildPack({ id: 'x', name: 'X', locale: 'ja-JP', version: '2026-07-25', tracks });
    expect(pack.yearRange).toEqual([1982, 1995]);
    expect(pack.tracks[0].year).toBe(1982);
  });

  it('パックの色相はIDから決まり、再実行しても変わらない', () => {
    expect(packHue('jpop-showa-reiwa')).toBe(packHue('jpop-showa-reiwa'));
    expect(packHue('anison')).not.toBe(packHue('jpop-showa-reiwa'));
    for (const id of ['a', 'anison', 'jpop-showa-reiwa', 'reiwa']) {
      expect(packHue(id)).toBeGreaterThanOrEqual(0);
      expect(packHue(id)).toBeLessThan(360);
    }
  });

  it('theme-hue を明示すればそれが使われる', () => {
    const pack = buildPack({
      id: 'x',
      name: 'X',
      locale: 'ja-JP',
      version: '2026-07-25',
      themeHue: 280,
      tracks,
    });
    expect(pack.theme).toEqual({ hue: 280 });
  });
});
