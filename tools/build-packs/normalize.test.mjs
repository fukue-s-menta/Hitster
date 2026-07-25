import { describe, expect, it } from 'vitest';
import {
  bestMatch,
  buildPack,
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
  });

  it('必須列が無ければ例外', () => {
    expect(() => parseSeedCsv('song,who\nA,B')).toThrow(/title \/ artist/);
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
    const r = pickYear({ override: 1975, musicbrainzYear: 2011, itunesYear: 2011 });
    expect(r).toMatchObject({ year: 1975, yearSource: 'manual', yearConfidence: 'high' });
    expect(r.warnings[0]).toMatch(/MusicBrainz/);
  });

  it('シードに年が無ければ MusicBrainz を使う', () => {
    const r = pickYear({ musicbrainzYear: 1975, itunesYear: 2011 });
    expect(r).toMatchObject({ year: 1975, yearSource: 'musicbrainz', yearConfidence: 'high' });
  });

  it('リマスター盤で iTunes とずれたら警告する', () => {
    const r = pickYear({ musicbrainzYear: 1975, itunesYear: 2011 });
    expect(r.warnings.join()).toMatch(/リマスター盤/);
  });

  // MusicBrainz の recording 検索はベスト盤・再録音を引き当てることがあるため、
  // 人間が書いたシードの年より優先させてはいけない（実測で31/168曲が壊れた）。
  it('シードの年は MusicBrainz より優先される', () => {
    const r = pickYear({ seedYear: 1983, musicbrainzYear: 2022 });
    expect(r).toMatchObject({ year: 1983, yearSource: 'manual', yearConfidence: 'high' });
  });

  it('大きく食い違うときは別録音の可能性を警告する', () => {
    expect(pickYear({ seedYear: 1983, musicbrainzYear: 2022 }).warnings.join()).toMatch(
      /別録音・ベスト盤/,
    );
  });

  it('僅差の食い違いは要確認として警告する', () => {
    const r = pickYear({ seedYear: 1986, musicbrainzYear: 1985 });
    expect(r.year).toBe(1986);
    expect(r.warnings.join()).toMatch(/要確認/);
  });

  it('シードと MusicBrainz が一致すれば警告は出ない', () => {
    expect(pickYear({ seedYear: 1990, musicbrainzYear: 1990 }).warnings).toEqual([]);
  });

  it('MusicBrainz が無ければシードCSVの年を使う', () => {
    const r = pickYear({ seedYear: 1990, itunesYear: 2005 });
    expect(r).toMatchObject({ year: 1990, yearSource: 'manual' });
  });

  it('最後の手段が iTunes、そのときは信頼度 low', () => {
    const r = pickYear({ itunesYear: 2011 });
    expect(r).toMatchObject({ year: 2011, yearSource: 'itunes', yearConfidence: 'low' });
  });

  it('何も無ければ null', () => {
    expect(pickYear({}).year).toBeNull();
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
