import type { Pack, PackTheme, ProviderId, Track, TrackIndex } from '../game/types';
import { playableWith } from '../game/rules';

export interface PackSummary {
  id: string;
  name: string;
  locale: string;
  version: string;
  yearRange: [number, number];
  trackCount: number;
  providers: string[];
  theme?: PackTheme;
}

export interface PackIndexFile {
  version: string;
  packs: PackSummary[];
}

/** GitHub Pages のサブパス配信に対応するため BASE_URL を前置する。 */
function packUrl(file: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}/packs/${file}`;
}

const cache = new Map<string, Promise<Pack>>();

export async function loadPackIndex(): Promise<PackSummary[]> {
  const res = await fetch(packUrl('index.json'));
  if (!res.ok) throw new Error(`パック一覧を読み込めませんでした (${res.status})`);
  const data = (await res.json()) as PackIndexFile;
  return data.packs;
}

export function loadPack(id: string): Promise<Pack> {
  const hit = cache.get(id);
  if (hit) return hit;
  const p = (async () => {
    const res = await fetch(packUrl(`${encodeURIComponent(id)}.json`));
    if (!res.ok) throw new Error(`パック "${id}" を読み込めませんでした (${res.status})`);
    return (await res.json()) as Pack;
  })();
  cache.set(id, p);
  return p;
}

export async function loadPacks(ids: readonly string[]): Promise<Pack[]> {
  return Promise.all(ids.map(loadPack));
}

/**
 * パックのアクセント色を CSS 変数に反映する。複数選んだ場合は先頭のパックを採用する。
 * 色相だけを渡し、明度・彩度は CSS 側で固定しているのでコントラストは崩れない。
 */
export function applyPackTheme(packs: readonly Pack[]): void {
  const hue = packs[0]?.theme?.hue;
  const root = document.documentElement;
  if (hue == null) root.style.removeProperty('--pack-hue');
  else root.style.setProperty('--pack-hue', String(hue));
}

export function buildIndex(packs: readonly Pack[]): TrackIndex {
  const map = new Map<string, Track>();
  for (const pack of packs) {
    for (const t of pack.tracks) map.set(t.id, t);
  }
  return map;
}

/** 選んだプロバイダで再生できる曲のIDだけを返す。 */
export function playableTrackIds(index: TrackIndex, provider: ProviderId): string[] {
  const out: string[] = [];
  for (const [id, track] of index) {
    if (playableWith(track, provider)) out.push(id);
  }
  return out;
}
