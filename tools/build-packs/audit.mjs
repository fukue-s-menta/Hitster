#!/usr/bin/env node
/**
 * データ源の精度を測る。パックは書き出さない。
 *
 *   node tools/build-packs/audit.mjs --seed seeds/jpop-showa-reiwa.csv [--limit 60]
 *
 * 目的:
 *   シードCSVに人手で入れた年を正解データとみなし、各ソースが何%一致するかを出す。
 *   「年を書かずに自動取得へ任せてよいか」を、感覚ではなく数字で決めるための道具。
 *
 * 背景:
 *   MusicBrainz の recording を limit=10 で引く実装は、J-POP 168曲のうち31曲で
 *   年を誤った（ベスト盤・再録音を拾う）。引き方を変えて改善したか、また
 *   Wikipedia の方が当たるかを、同じ物差しで比べる。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from './http.mjs';
import { lookupRecording, lookupSingle } from './musicbrainz.mjs';
import { lookupRelease } from './wikipedia.mjs';
import { parseSeedCsv } from './normalize.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const args = { seed: 'seeds/jpop-showa-reiwa.csv', limit: 0, contact: 'https://github.com/fukue-s-menta/Hitster' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--seed') args.seed = argv[++i];
    else if (argv[i] === '--limit') args.limit = Number(argv[++i]);
    else if (argv[i] === '--contact') args.contact = argv[++i];
  }
  return args;
}

/** 均等に間引く。先頭だけ見ると年代が偏るので。 */
function sample(items, n) {
  if (!n || n >= items.length) return items;
  const step = items.length / n;
  return Array.from({ length: n }, (_, i) => items[Math.floor(i * step)]);
}

function summarize(name, rows) {
  const answered = rows.filter((r) => r.got != null);
  const exact = answered.filter((r) => r.got === r.expected);
  const near = answered.filter((r) => Math.abs(r.got - r.expected) <= 1);
  const pct = (n, d) => (d === 0 ? '  -  ' : `${((n / d) * 100).toFixed(1).padStart(5)}%`);
  return {
    name,
    line:
      `${name.padEnd(22)} 回答 ${String(answered.length).padStart(3)}/${String(rows.length).padStart(3)}` +
      ` (${pct(answered.length, rows.length)})` +
      `  完全一致 ${pct(exact.length, answered.length)}` +
      `  ±1年 ${pct(near.length, answered.length)}`,
    misses: answered
      .filter((r) => r.got !== r.expected)
      .sort((a, b) => Math.abs(b.got - b.expected) - Math.abs(a.got - a.expected)),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const text = await readFile(path.resolve(ROOT, args.seed), 'utf8');
  const seeds = sample(
    parseSeedCsv(text).filter((s) => s.year != null),
    args.limit,
  );

  console.log(`検証対象: ${args.seed} から ${seeds.length} 曲（シードの年を正解とみなす）\n`);

  const ua = `YearLinePackBuilder/1.0 ( ${args.contact} )`;
  const mb = createClient({ minIntervalMs: 1100, userAgent: ua });
  const wiki = createClient({ minIntervalMs: 250, userAgent: ua });

  const results = { recording: [], single: [], wikipedia: [] };

  for (const [i, seed] of seeds.entries()) {
    process.stdout.write(`  [${i + 1}/${seeds.length}] ${seed.artist} — ${seed.title} ... `);
    const [rec, sgl, wp] = await Promise.allSettled([
      lookupRecording(mb, seed),
      lookupSingle(mb, seed),
      lookupRelease(wiki, seed),
    ]);
    const got = (s) => (s.status === 'fulfilled' ? (s.value?.year ?? null) : null);
    const row = { expected: seed.year, title: seed.title, artist: seed.artist };
    results.recording.push({ ...row, got: got(rec) });
    results.single.push({ ...row, got: got(sgl) });
    results.wikipedia.push({ ...row, got: got(wp) });
    console.log(`正=${seed.year} rec=${got(rec) ?? '-'} single=${got(sgl) ?? '-'} wiki=${got(wp) ?? '-'}`);
  }

  console.log('\n=== 結果 ===');
  const summaries = Object.entries(results).map(([k, v]) => summarize(k, v));
  for (const s of summaries) console.log(s.line);

  for (const s of summaries) {
    if (s.misses.length === 0) continue;
    console.log(`\n--- ${s.name} の外れ（ズレの大きい順・上位10件）---`);
    for (const m of s.misses.slice(0, 10)) {
      console.log(`  ${m.expected} → ${m.got} (${m.got - m.expected > 0 ? '+' : ''}${m.got - m.expected}) ${m.artist} — ${m.title}`);
    }
  }

  console.log(
    '\n判断の目安: 完全一致が95%以上なら、年を書かずに自動取得へ任せてよい。' +
      '\nそれ未満なら、年はシードCSVに人手で書き、自動取得は補助に留めること。',
  );
}

main().catch((e) => {
  console.error(`エラー: ${e.message}`);
  process.exit(1);
});
