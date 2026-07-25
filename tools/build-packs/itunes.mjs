/**
 * iTunes Search API から 30秒プレビューURL・アートワーク・Apple Music ID を取る。
 *
 * 制約:
 *  - 約20 req/分。超えると 403。
 *  - CORS 非対応 → ビルド時にしか叩けない（実行時に叩かない理由がこれ）。
 *
 * 注意: プレビュー音源そのものを再配布してはいけない。URL の参照に留めること。
 */

import { bestMatch } from './normalize.mjs';

const BASE = 'https://itunes.apple.com/search';

export async function lookupTrack(client, seed, country = 'JP') {
  const term = `${seed.artist} ${seed.title}`;
  const url = `${BASE}?term=${encodeURIComponent(term)}&country=${country}&media=music&entity=song&limit=15`;
  const data = await client.getJson(url);

  const candidates = (data.results ?? []).map((r) => ({
    title: r.trackName,
    artist: r.artistName,
    trackId: r.trackId,
    previewUrl: r.previewUrl ?? null,
    // 100x100 で返るので、必要なら差し替えて大きいものを使う
    artworkUrl: (r.artworkUrl100 ?? r.artworkUrl60 ?? null),
    releaseDate: r.releaseDate ?? null,
    trackViewUrl: r.trackViewUrl ?? null,
  }));

  // プレビューを持つ候補を優先する（持たない盤しか無ければ諦めて返す）
  const withPreview = candidates.filter((c) => c.previewUrl);
  const match = bestMatch(seed, withPreview.length > 0 ? withPreview : candidates);
  if (!match) return null;
  return { ...match.candidate, score: match.score };
}

/** 100x100bb.jpg -> 300x300bb.jpg */
export function upscaleArtwork(url, size = 300) {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.$1`);
}
