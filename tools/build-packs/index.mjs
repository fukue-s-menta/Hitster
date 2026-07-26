#!/usr/bin/env node
/**
 * 問題プール（packs/*.json）のビルド。
 *
 *   node tools/build-packs/index.mjs [options]
 *
 * options:
 *   --seed <path>     シードCSV（省略時は seeds/*.csv を全て処理）
 *   --out <dir>       出力先（既定: public/packs）
 *   --country <cc>    iTunes Search API のストア（既定: JP）
 *   --offline         ネットワークを使わず、シードCSVの year だけでパックを作る
 *   --no-verify       プレビューURLの HEAD 生存確認を省略する
 *   --contact <url>   MusicBrainz に送る User-Agent の連絡先
 *
 * 出力: <out>/<id>.json と <out>/<id>.report.md
 */

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from './http.mjs';
import { lookupRecording, lookupSingle } from './musicbrainz.mjs';
import { lookupRelease } from './wikipedia.mjs';
import { lookupTrack, upscaleArtwork } from './itunes.mjs';
import {
  buildPack,
  checkMonth,
  formatReport,
  normalizeKey,
  parseSeedCsv,
  pickYear,
  seedKey,
} from './normalize.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const args = {
    seed: null,
    out: path.join(ROOT, 'public', 'packs'),
    country: 'JP',
    offline: false,
    verify: true,
    contact: 'https://github.com/fukue-s-menta/Hitster',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offline') args.offline = true;
    else if (a === '--no-verify') args.verify = false;
    else if (a === '--seed') args.seed = argv[++i];
    else if (a === '--out') args.out = path.resolve(argv[++i]);
    else if (a === '--country') args.country = argv[++i];
    else if (a === '--contact') args.contact = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log(readFileSyncHelp());
      process.exit(0);
    }
  }
  return args;
}

function readFileSyncHelp() {
  return `使い方: node tools/build-packs/index.mjs [--seed <csv>] [--out <dir>] [--country JP] [--offline] [--no-verify]`;
}

/** CSV 先頭のコメント行 `# name: ...` からパックのメタ情報を読む。 */
function readMeta(text, fallbackId) {
  const meta = { id: fallbackId, name: fallbackId, locale: 'ja-JP', themeHue: null };
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('#')) break;
    const m = /^#\s*(id|name|locale|theme-hue)\s*:\s*(.+?)\s*$/.exec(line);
    if (m) meta[m[1] === 'theme-hue' ? 'themeHue' : m[1]] = m[2];
  }
  return meta;
}

function stableHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

async function loadOverrides() {
  const p = path.join(ROOT, 'seeds', 'overrides.json');
  if (!existsSync(p)) return {};
  const raw = JSON.parse(await readFile(p, 'utf8'));
  // キーは "アーティスト — 曲名" の自由記述でよい。照合キーに正規化して引く。
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('_')) continue; // コメント用のキー
    const [artist, title] = k.split(/\s*[—–-]{1,2}\s*/);
    out[`${normalizeKey(artist ?? '')} ${normalizeKey(title ?? '')}`] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------

/**
 * 既に出力済みのパックから、取得済みの音源とアートワークを読み込む。
 *
 * オフラインモードは API を叩かないので、これが無いと再生成のたびに
 * プレビューURLを全て失う。曲のIDは取得元によって変わりうるため、
 * アーティスト名＋曲名の正規化キーで突き合わせる。
 */
async function loadExistingAssets(outDir, packId) {
  const p = path.join(outDir, `${packId}.json`);
  if (!existsSync(p)) return {};
  try {
    const prev = JSON.parse(await readFile(p, 'utf8'));
    const byKey = {};
    for (const t of prev.tracks ?? []) {
      byKey[`${normalizeKey(t.artist)} ${normalizeKey(t.title)}`] = {
        id: t.id,
        sources: t.sources ?? {},
        artworkUrl: t.artworkUrl ?? null,
      };
    }
    return byKey;
  } catch {
    return {};
  }
}

async function buildOne(seedPath, args, overrides) {
  const text = await readFile(seedPath, 'utf8');
  const fallbackId = path.basename(seedPath, '.csv');
  const meta = readMeta(text, fallbackId);
  const seeds = parseSeedCsv(text);
  const existing = await loadExistingAssets(args.out, meta.id);

  console.log(`\n▶ ${meta.id}: ${seeds.length} 曲`);
  const carried = Object.keys(existing).length;
  if (args.offline && carried > 0) {
    console.log(`  取得済みの音源 ${carried} 件を引き継ぎます`);
  }

  const mb = args.offline
    ? null
    : createClient({
        minIntervalMs: 1100, // 1 req/sec 制限を守る
        userAgent: `YearLinePackBuilder/1.0 ( ${args.contact} )`,
      });
  const itunes = args.offline
    ? null
    : createClient({
        minIntervalMs: 3200, // 約20 req/分
        userAgent: `YearLinePackBuilder/1.0 ( ${args.contact} )`,
      });
  // プレビューURLの生存確認は audio-ssl.itunes.apple.com（静的配信）宛てで、
  // Search API の 20req/分 とは別物。同じ絞りをかけると1曲あたり3.2秒余計に
  // かかるだけなので、別クライアントで軽く回す。
  // Wikipedia は年の主ソース。Wikimedia の方針に従い連絡先入りUAで、直列＋間隔で回す。
  const wiki = args.offline
    ? null
    : createClient({
        minIntervalMs: 250,
        userAgent: `YearLinePackBuilder/1.0 ( ${args.contact} )`,
      });
  const cdn = args.offline
    ? null
    : createClient({
        minIntervalMs: 120,
        userAgent: `YearLinePackBuilder/1.0 ( ${args.contact} )`,
        maxRetries: 2,
      });

  const tracks = [];
  const warnings = [];
  const missing = [];

  for (const [i, seed] of seeds.entries()) {
    const key = seedKey(seed);
    const ov = overrides[key] ?? {};
    if (ov.skip) {
      missing.push({ ...seed, reason: 'overrides.json で skip 指定' });
      continue;
    }

    let wpResult = null;
    let sglResult = null;
    let mbResult = null;
    let itResult = null;
    if (!args.offline) {
      process.stdout.write(`  [${i + 1}/${seeds.length}] ${seed.artist} — ${seed.title} ... `);
      // 別ホストで絞りも独立しているので同時に投げる。直列だと待ち時間が足し算になる。
      // MusicBrainz への2本は同じクライアントを共有するので 1req/秒 は守られる。
      const settled = await Promise.allSettled([
        lookupRelease(wiki, seed),
        lookupSingle(mb, seed),
        lookupRecording(mb, seed),
        lookupTrack(itunes, seed, args.country),
      ]);
      const names = ['Wikipedia', 'MusicBrainz シングル', 'MusicBrainz レコーディング', 'iTunes'];
      const values = settled.map((s, n) => {
        if (s.status === 'fulfilled') return s.value;
        warnings.push(`${seed.artist} — ${seed.title}: ${names[n]} 失敗 (${s.reason?.message})`);
        return null;
      });
      [wpResult, sglResult, mbResult, itResult] = values;
      console.log(
        `wiki=${wpResult?.year ?? '-'} single=${sglResult?.year ?? '-'} rec=${mbResult?.year ?? '-'} itunes=${itResult?.previewUrl ? 'preview' : '-'}`,
      );
    }

    const picked = pickYear({
      override: ov.year ?? null,
      seedYear: seed.year,
      yearHint: seed.yearHint,
      wikipediaYear: wpResult?.year ?? null,
      singleYear: sglResult?.year ?? null,
      recordingYear: mbResult?.year ?? null,
      itunesYear: itResult?.releaseDate ? Number(itResult.releaseDate.slice(0, 4)) : null,
    });
    // オフラインでは照合相手がいないので、シードに年がある限り警告は出ない
    for (const w of picked.warnings) warnings.push(`${seed.artist} — ${seed.title}: ${w}`);

    if (picked.year == null) {
      // 推測で埋めるくらいなら落とす。理由（食い違い／裏が取れない）はそのまま残す。
      missing.push({ ...seed, reason: picked.warnings[picked.warnings.length - 1] ?? '年が不明' });
      continue;
    }

    // 発売月は人が書いたものだけを信用する（iTunes の日付は収録盤のものなので）
    const month = ov.month ?? seed.month ?? null;
    for (const w of checkMonth({
      seedYear: picked.year,
      seedMonth: month,
      itunesDate: itResult?.releaseDate ?? null,
    })) {
      warnings.push(`${seed.artist} — ${seed.title}: ${w}`);
    }

    // 前回取得した音源を引き継ぐ。オフラインでは API を引けないので必須だが、
    // オンラインでも「今回たまたま iTunes が見つけられなかった」だけで音源を
    // 失わないよう同じ経路を使う。生存確認は下の HEAD で行うので、
    // 本当に死んだURLはこれまで通り落ちる。
    const prev = existing[key];
    const sources = prev ? { ...prev.sources } : {};
    let previewUrl = ov.previewUrl ?? itResult?.previewUrl ?? prev?.sources?.preview?.url ?? null;
    const carriedPreview = !itResult?.previewUrl && !ov.previewUrl && previewUrl != null;
    if (previewUrl && args.verify && !args.offline) {
      const alive = await cdn.isAlive(previewUrl);
      if (!alive) {
        warnings.push(`${seed.artist} — ${seed.title}: プレビューURLが死んでいます`);
        previewUrl = null;
      } else if (carriedPreview) {
        warnings.push(
          `${seed.artist} — ${seed.title}: iTunes で再照合できず、前回のプレビューURLを引き継ぎました（生存確認は通過）`,
        );
      }
    }
    if (previewUrl && !(carriedPreview && sources.preview)) {
      sources.preview = {
        url: previewUrl,
        durationSec: 30,
        provider: 'itunes',
        verifiedAt: new Date().toISOString().slice(0, 10),
      };
    }
    if (ov.spotifyUri) sources.spotify = { uri: ov.spotifyUri };
    if (ov.youtubeVideoId) {
      sources.youtube = { videoId: ov.youtubeVideoId, startSec: ov.youtubeStartSec ?? 0 };
    }
    const appleId = ov.appleMusicId ?? itResult?.trackId ?? prev?.sources?.appleMusic?.id ?? null;
    if (appleId) sources.appleMusic = { id: String(appleId) };

    const artworkUrl = itResult?.artworkUrl
      ? upscaleArtwork(itResult.artworkUrl, 300)
      : (prev?.artworkUrl ?? null);

    // オフラインでは前回のIDを保ち、保存済みゲームが壊れないようにする
    const id = ov.mbid
      ? `mb:${ov.mbid}`
      : mbResult?.mbid
        ? `mb:${mbResult.mbid}`
        : prev?.id
          ? prev.id
          : appleId
            ? `itunes:${appleId}`
            : `seed:${stableHash(key)}`;

    tracks.push({
      id,
      title: ov.title ?? seed.title,
      artist: ov.artist ?? seed.artist,
      ...((ov.work ?? seed.work) ? { work: ov.work ?? seed.work } : {}),
      year: picked.year,
      ...(month != null
        ? { releaseDate: `${picked.year}-${String(month).padStart(2, '0')}` }
        : {}),
      yearSource: picked.yearSource,
      yearConfidence: picked.yearConfidence,
      ...(artworkUrl ? { artworkUrl } : {}),
      sources,
      ...(seed.tags.length > 0 ? { tags: seed.tags } : {}),
    });
  }

  // 同じ曲が二重に入るのを防ぐ
  const seen = new Set();
  const deduped = tracks.filter((t) => {
    const k = t.id;
    if (seen.has(k)) {
      warnings.push(`重複を除去: ${t.artist} — ${t.title}`);
      return false;
    }
    seen.add(k);
    return true;
  });

  if (deduped.length === 0) throw new Error(`${meta.id}: 1曲も取り込めませんでした`);

  const pack = buildPack({
    id: meta.id,
    name: meta.name,
    locale: meta.locale,
    version: new Date().toISOString().slice(0, 10),
    themeHue: meta.themeHue == null ? null : Number(meta.themeHue),
    tracks: deduped,
  });

  await mkdir(args.out, { recursive: true });
  const outJson = path.join(args.out, `${pack.id}.json`);
  const outReport = path.join(args.out, `${pack.id}.report.md`);
  await writeFile(outJson, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
  await writeFile(outReport, formatReport(pack, warnings, missing), 'utf8');

  console.log(`  → ${path.relative(ROOT, outJson)} (${pack.tracks.length} 曲, ${pack.yearRange.join('–')})`);
  if (warnings.length > 0) console.log(`  ⚠ 警告 ${warnings.length} 件（レポート参照）`);
  if (missing.length > 0) console.log(`  ⚠ 取り込めなかった曲 ${missing.length} 件`);
  return pack;
}

/** 今回生成したパックで既存の一覧を更新する。触っていないパックはそのまま残す。 */
function mergeIndexEntries(previous, current) {
  const byId = new Map(previous.map((p) => [p.id, p]));
  for (const p of current) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const overrides = await loadOverrides();

  let seedFiles;
  if (args.seed) {
    seedFiles = [path.resolve(args.seed)];
  } else {
    const dir = path.join(ROOT, 'seeds');
    seedFiles = (await readdir(dir)).filter((f) => f.endsWith('.csv')).map((f) => path.join(dir, f));
  }
  if (seedFiles.length === 0) throw new Error('シードCSVが見つかりません（seeds/*.csv）');

  if (args.offline) {
    console.log('オフラインモード: シードCSVの year をそのまま採用します（音源URLは付きません）');
  }

  const packs = [];
  for (const f of seedFiles) packs.push(await buildOne(f, args, overrides));

  // 一覧（アプリ側はこれを読んでパック選択画面を作る）。
  // --seed で一部だけ再生成したときに他のパックを消さないよう、既存の一覧に上書きする。
  const indexPath = path.join(args.out, 'index.json');
  let previousEntries = [];
  if (existsSync(indexPath)) {
    try {
      previousEntries = JSON.parse(await readFile(indexPath, 'utf8')).packs ?? [];
    } catch {
      previousEntries = [];
    }
  }
  await writeFile(
    indexPath,
    `${JSON.stringify(
      {
        version: new Date().toISOString().slice(0, 10),
        packs: mergeIndexEntries(
          previousEntries,
          packs.map((p) => ({
            id: p.id,
            name: p.name,
            locale: p.locale,
            version: p.version,
            yearRange: p.yearRange,
            theme: p.theme,
            trackCount: p.tracks.length,
            providers: ['preview', 'youtube', 'spotify', 'appleMusic'].filter((k) =>
              p.tracks.some((t) => t.sources[k]),
            ),
          })),
        ),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`\n→ ${path.relative(ROOT, indexPath)}`);
}

main().catch((e) => {
  console.error(`エラー: ${e.message}`);
  process.exit(1);
});
