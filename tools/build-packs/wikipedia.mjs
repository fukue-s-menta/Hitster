/**
 * 日本語版 Wikipedia から発売日を取る。
 *
 * 日本の楽曲、特にシングルは記事の Infobox に「発売日」が明記されていることが多く、
 * MusicBrainz が原盤ではなくベスト盤を拾ってしまう問題が起きにくい。
 *
 * 制約:
 *  - Wikimedia の API 利用方針により、連絡先を含む User-Agent が必須
 *  - 過度な並列アクセスは避ける（このプロジェクトでは直列 + 間隔で回す）
 *
 * 取得するのは「曲名・歌手名・発売日」という事実だけで、記事本文は使わない。
 */

import { normalizeKey, similarity } from './normalize.mjs';

const API = 'https://ja.wikipedia.org/w/api.php';

/** Infobox の発売日フィールドから年と月を取り出す。 */
export function parseReleaseDate(wikitext) {
  if (!wikitext) return null;
  // 「発売日」「リリース」「Released」のいずれか。まず行末までを取る。
  const field = /^\s*\|\s*(?:発売日|リリース|Released|released)\s*=\s*(.*)$/m.exec(wikitext);
  if (!field) return null;
  const line = field[1];

  // {{Start date|1983|3|21}} はテンプレート内にパイプを含むので先に見る
  const start = /\{\{\s*[Ss]tart date[^}]*?\|\s*(\d{4})\s*\|\s*(\d{1,2})/.exec(line);
  if (start) return { year: Number(start[1]), month: Number(start[2]) };

  // それ以外はテンプレートを畳んでから、次のフィールド区切りまでを値とみなす
  const value = line.replace(/\{\{[^}]*\}\}/g, ' ').split('|')[0];

  // [[1983年]][[3月21日]] / 1983年3月21日 / 1983年3月
  const ym = /(\d{4})\s*年\D{0,4}?(\d{1,2})\s*月/.exec(value);
  if (ym) return { year: Number(ym[1]), month: Number(ym[2]) };

  // 1983-03-21
  const iso = /(\d{4})-(\d{2})/.exec(value);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]) };

  const yOnly = /(\d{4})\s*年/.exec(value);
  if (yOnly) return { year: Number(yOnly[1]), month: null };

  return null;
}

/** その記事が本当にこの曲のものか、記事名と歌手名の両面から確かめる。 */
export function looksLikeSong(pageTitle, wikitext, seed) {
  // 記事名は「曲名」または「曲名 (曲)」「曲名 (○○の曲)」などの形を取る
  const bare = pageTitle.replace(/\s*\([^)]*\)\s*$/, '');
  if (similarity(bare, seed.title) < 0.8) return false;
  // 本文に歌手名が出てくることを最低限の裏取りにする
  return normalizeKey(wikitext).includes(normalizeKey(seed.artist));
}

async function fetchWikitext(client, title) {
  const url = `${API}?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&formatversion=2&titles=${encodeURIComponent(title)}`;
  const data = await client.getJson(url);
  const page = data?.query?.pages?.[0];
  if (!page || page.missing) return null;
  return page.revisions?.[0]?.slots?.main?.content ?? null;
}

/**
 * 曲を探して発売年月を返す。見つからなければ null。
 * @returns {Promise<{year:number, month:number|null, page:string}|null>}
 */
export async function lookupRelease(client, seed) {
  const search = `${API}?action=query&format=json&formatversion=2&list=search&srlimit=5&srsearch=${encodeURIComponent(
    `${seed.title} ${seed.artist}`,
  )}`;
  const found = await client.getJson(search);
  const hits = found?.query?.search ?? [];

  for (const hit of hits) {
    const wikitext = await fetchWikitext(client, hit.title);
    if (!wikitext) continue;
    if (!looksLikeSong(hit.title, wikitext, seed)) continue;
    const date = parseReleaseDate(wikitext);
    if (date) return { ...date, page: hit.title };
  }
  return null;
}
