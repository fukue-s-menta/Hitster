/**
 * MusicBrainz から recording の first-release-date（原曲の初出年）を取る。
 *
 * 制約:
 *  - 1 req/sec（匿名UAは強くスロットリングされるので UA に連絡先を入れる）
 *  - 検索は Lucene 構文
 */

import { bestMatch, yearOf } from './normalize.mjs';

const BASE = 'https://musicbrainz.org/ws/2';

function esc(s) {
  return String(s).replace(/([+\-!(){}[\]^"~*?:\\/])/g, '\\$1');
}

export async function lookupRecording(client, seed) {
  const query = `recording:"${esc(seed.title)}" AND artist:"${esc(seed.artist)}"`;
  const url = `${BASE}/recording?query=${encodeURIComponent(query)}&fmt=json&limit=10`;
  const data = await client.getJson(url);

  const candidates = (data.recordings ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    artist: (r['artist-credit'] ?? []).map((a) => a.name).join(''),
    // first-release-date は「この録音が最初に世に出た日」。リマスターの影響を受けない。
    year: yearOf(r['first-release-date']),
    score: r.score ?? 0,
  }));

  const withYear = candidates.filter((c) => c.year != null);
  const match = bestMatch(seed, withYear.length > 0 ? withYear : candidates);
  if (!match) return null;

  // 同一録音の別エントリが混ざることがあるため、十分に一致した候補の中で
  // 最も古い年を採る（＝オリジナルのリリース年に寄せる）。
  const near = withYear.filter((c) => bestMatch(seed, [c]) != null);
  const year =
    near.length > 0 ? Math.min(...near.map((c) => c.year)) : match.candidate.year ?? null;

  return { mbid: match.candidate.id, year, score: match.score, title: match.candidate.title, artist: match.candidate.artist };
}
