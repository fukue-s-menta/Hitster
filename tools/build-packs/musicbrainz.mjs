/**
 * MusicBrainz から原曲の初出年を取る。
 *
 * 制約:
 *  - 1 req/sec（匿名UAは強くスロットリングされるので UA に連絡先を入れる）
 *  - 検索は Lucene 構文
 *
 * 2026-07 の実測で、recording を limit=10 で引くやり方は日本の楽曲に対して
 * 精度が出ないことが分かった（168曲中31曲で誤り。ベスト盤・再録音を拾う）。
 * 関連度順の上位10件に原盤が入らないのが主因と見て、次の2点を変えている。
 *
 *  1. limit を増やし、候補を widely 取ってから最も古い一致を選ぶ
 *  2. シングルの release group も引く。release group の first-release-date は
 *     「そのシングルが最初に世に出た日」なので、収録盤の影響を受けにくい
 *
 * どちらが効いているかは tools/build-packs/audit.mjs で計測できる。
 */

import { bestMatch, yearOf } from './normalize.mjs';

const BASE = 'https://musicbrainz.org/ws/2';
const LIMIT = 50;

function esc(s) {
  return String(s).replace(/([+\-!(){}[\]^"~*?:\\/])/g, '\\$1');
}

/** 一致した候補のうち最も古い年。候補が無ければ null。 */
function earliestMatch(seed, candidates) {
  const near = candidates.filter((c) => c.year != null && bestMatch(seed, [c]) != null);
  if (near.length === 0) return null;
  return near.reduce((best, c) => (c.year < best.year ? c : best), near[0]);
}

/** recording 検索。個々の録音が最初に世に出た日を見る。 */
export async function lookupRecording(client, seed) {
  const query = `recording:"${esc(seed.title)}" AND artist:"${esc(seed.artist)}"`;
  const url = `${BASE}/recording?query=${encodeURIComponent(query)}&fmt=json&limit=${LIMIT}`;
  const data = await client.getJson(url);

  const candidates = (data.recordings ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    artist: (r['artist-credit'] ?? []).map((a) => a.name).join(''),
    year: yearOf(r['first-release-date']),
    score: r.score ?? 0,
  }));

  const best = earliestMatch(seed, candidates);
  if (!best) {
    const any = bestMatch(seed, candidates);
    return any ? { mbid: any.candidate.id, year: any.candidate.year ?? null, source: 'recording' } : null;
  }
  return { mbid: best.id, year: best.year, source: 'recording' };
}

/**
 * シングルの release group 検索。
 * 日本の市場はシングル中心なので、主題歌・ヒット曲はたいてい単独シングルがある。
 */
export async function lookupSingle(client, seed) {
  const query = `releasegroup:"${esc(seed.title)}" AND artist:"${esc(seed.artist)}" AND primarytype:single`;
  const url = `${BASE}/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=${LIMIT}`;
  const data = await client.getJson(url);

  const candidates = (data['release-groups'] ?? []).map((g) => ({
    id: g.id,
    title: g.title,
    artist: (g['artist-credit'] ?? []).map((a) => a.name).join(''),
    year: yearOf(g['first-release-date']),
    score: g.score ?? 0,
  }));

  const best = earliestMatch(seed, candidates);
  return best ? { mbid: best.id, year: best.year, source: 'single' } : null;
}
