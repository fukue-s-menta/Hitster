import type { Span } from './rules';
import type { GameConfig, Track, TrackIndex } from './types';

/** 年だけ分かっているカードの区間（その年のどこか）。 */
export const yr = (y: number): Span => ({ min: y * 12, max: y * 12 + 11 });
export const yrs = (...ys: number[]): Span[] => ys.map(yr);
/** 発売月まで分かっているカードの区間（幅ゼロ）。 */
export const ym = (y: number, m: number): Span => ({ min: y * 12 + m - 1, max: y * 12 + m - 1 });

/** 年だけを指定してテスト用のトラックを作る。id は "t<year>-<n>"。 */
export function makeTracks(years: readonly number[]): Track[] {
  const seen = new Map<number, number>();
  return years.map((year) => {
    const n = (seen.get(year) ?? 0) + 1;
    seen.set(year, n);
    return {
      id: `t${year}-${n}`,
      title: `Song ${year}-${n}`,
      artist: `Artist ${year}`,
      year,
      yearSource: 'manual',
      yearConfidence: 'high',
      sources: { preview: { url: 'https://example.test/a.m4a', durationSec: 30, provider: 'test' } },
    } satisfies Track;
  });
}

export function makeIndex(tracks: readonly Track[]): TrackIndex {
  return new Map(tracks.map((t) => [t.id, t]));
}

export function testConfig(patch: Partial<GameConfig> = {}): GameConfig {
  return {
    mode: 'original',
    targetCards: 10,
    provider: 'preview',
    packIds: ['test'],
    clipSec: 30,
    revealDelaySec: 3,
    startMode: 'countdown',
    tokensEnabled: true,
    stealEnabled: true,
    seed: 1,
    ...patch,
  };
}

export const NO_DECLARATION = { title: false, artist: false, year: false };
export const FULL_DECLARATION = { title: true, artist: true, year: true };
