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
    const r = pickYear({ override: 1975, wikipediaYear: 2011, musicbrainzYear: 2011 });
    expect(r).toMatchObject({ year: 1975, yearSource: 'manual', yearConfidence: 'high' });
  });

  // 人が書いた年 > 自動取得。実測で Wikipedia 96.3% / MusicBrainz 84.7% だったため、
  // どちらも人手の年を覆さない。
  it('シードの年は自動取得より優先される', () => {
    const r = pickYear({ seedYear: 1983, wikipediaYear: 1984, musicbrainzYear: 2022 });
    expect(r).toMatchObject({ year: 1983, yearSource: 'manual', yearConfidence: 'high' });
  });

  it('シードと食い違ったソースは名前つきで警告する', () => {
    const w = pickYear({ seedYear: 1983, wikipediaYear: 1984, musicbrainzYear: 2022 }).warnings.join();
    expect(w).toMatch(/Wikipedia は 1984。要確認/);
    expect(w).toMatch(/MusicBrainz は 2022 で \+39 年。別録音・ベスト盤/);
  });

  it('シードと一致すれば警告は出ない', () => {
    expect(pickYear({ seedYear: 1990, wikipediaYear: 1990, musicbrainzYear: 1990 }).warnings).toEqual(
      [],
    );
  });

  it('シードが無ければ Wikipedia を採用し、信頼度は high', () => {
    const r = pickYear({ wikipediaYear: 1979, musicbrainzYear: 2003 });
    expect(r).toMatchObject({ year: 1979, yearSource: 'wikipedia', yearConfidence: 'high' });
    expect(r.warnings.join()).toMatch(/MusicBrainz は 2003/);
  });

  // 日本の楽曲では原盤ではなくベスト盤を拾うことがあるので low に落とす
  it('MusicBrainz しか無ければ採用するが信頼度は low', () => {
    const r = pickYear({ musicbrainzYear: 1985 });
    expect(r).toMatchObject({ year: 1985, yearSource: 'musicbrainz', yearConfidence: 'low' });
    expect(r.warnings.join()).toMatch(/要目視確認/);
  });

  it('最後の手段が iTunes、そのときも low', () => {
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
