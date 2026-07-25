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
import { lookupRecording } from './musicbrainz.mjs';
import { lookupTrack, upscaleArtwork } from './itunes.mjs';
import { buildPack, formatReport, normalizeKey, parseSeedCsv, pickYear, seedKey } from './normalize.mjs';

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

async function buildOne(seedPath, args, overrides) {
  const text = await readFile(seedPath, 'utf8');
  const fallbackId = path.basename(seedPath, '.csv');
  const meta = readMeta(text, fallbackId);
  const seeds = parseSeedCsv(text);

  console.log(`\n▶ ${meta.id}: ${seeds.length} 曲`);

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

    let mbResult = null;
    let itResult = null;
    if (!args.offline) {
      process.stdout.write(`  [${i + 1}/${seeds.length}] ${seed.artist} — ${seed.title} ... `);
      try {
        mbResult = await lookupRecording(mb, seed);
      } catch (e) {
        warnings.push(`${seed.artist} — ${seed.title}: MusicBrainz 失敗 (${e.message})`);
      }
      try {
        itResult = await lookupTrack(itunes, seed, args.country);
      } catch (e) {
        warnings.push(`${seed.artist} — ${seed.title}: iTunes 失敗 (${e.message})`);
      }
      console.log(`mb=${mbResult?.year ?? '-'} itunes=${itResult?.previewUrl ? 'preview' : '-'}`);
    }

    const picked = pickYear({
      override: ov.year ?? null,
      musicbrainzYear: mbResult?.year ?? null,
      itunesYear: itResult?.releaseDate ? Number(itResult.releaseDate.slice(0, 4)) : null,
      seedYear: seed.year,
    });
    for (const w of picked.warnings) {
      // オフラインモードでは MusicBrainz を引かないのが当たり前なので警告しない
      if (args.offline && w.startsWith('MusicBrainz で見つからず')) continue;
      warnings.push(`${seed.artist} — ${seed.title}: ${w}`);
    }

    if (picked.year == null) {
      missing.push({ ...seed, reason: '年を決定できませんでした' });
      continue;
    }

    const sources = {};
    let previewUrl = ov.previewUrl ?? itResult?.previewUrl ?? null;
    if (previewUrl && args.verify && !args.offline) {
      const alive = await itunes.isAlive(previewUrl);
      if (!alive) {
        warnings.push(`${seed.artist} — ${seed.title}: プレビューURLが死んでいます`);
        previewUrl = null;
      }
    }
    if (previewUrl) {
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
    const appleId = ov.appleMusicId ?? itResult?.trackId ?? null;
    if (appleId) sources.appleMusic = { id: String(appleId) };

    const id = ov.mbid
      ? `mb:${ov.mbid}`
      : mbResult?.mbid
        ? `mb:${mbResult.mbid}`
        : appleId
          ? `itunes:${appleId}`
          : `seed:${stableHash(key)}`;

    tracks.push({
      id,
      title: ov.title ?? seed.title,
      artist: ov.artist ?? seed.artist,
      year: picked.year,
      yearSource: picked.yearSource,
      yearConfidence: picked.yearConfidence,
      ...(itResult?.artworkUrl ? { artworkUrl: upscaleArtwork(itResult.artworkUrl, 300) } : {}),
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

  // 一覧（アプリ側はこれを読んでパック選択画面を作る）
  const indexPath = path.join(args.out, 'index.json');
  await writeFile(
    indexPath,
    `${JSON.stringify(
      {
        version: new Date().toISOString().slice(0, 10),
        packs: packs.map((p) => ({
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
