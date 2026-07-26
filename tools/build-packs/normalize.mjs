/**
 * パック生成の純粋関数部分。ネットワークに触れないので単体テストできる。
 */

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** RFC4180 相当の最小 CSV パーサ（引用符・埋め込みカンマ・改行に対応）。 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      i++;
      continue;
    }
    if (c === ',') {
      endField();
      i++;
      continue;
    }
    if (c === '\n') {
      endRow();
      i++;
      continue;
    }
    field += c;
    i++;
  }
  endRow();
  return rows;
}

/**
 * シードCSVを読む。ヘッダ必須：title,artist[,year][,tags]
 * `#` で始まる行はコメント。
 */
export function parseSeedCsv(text) {
  const rows = parseCsv(text).filter((r) => !(r[0] ?? '').trim().startsWith('#'));
  if (rows.length === 0) throw new Error('シードCSVが空です');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const iTitle = header.indexOf('title');
  const iArtist = header.indexOf('artist');
  const iYear = header.indexOf('year');
  const iTags = header.indexOf('tags');
  if (iTitle < 0 || iArtist < 0) {
    throw new Error('シードCSVに title / artist 列が必要です');
  }

  const seeds = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const title = (row[iTitle] ?? '').trim();
    const artist = (row[iArtist] ?? '').trim();
    if (!title || !artist) continue;
    // year 列は "1985" でも "2023-04" でもよい。月まで書けば月精度で判定される。
    const rawYear = iYear >= 0 ? (row[iYear] ?? '').trim() : '';
    const ym = /^(\d{4})(?:-(\d{2}))?(?:-\d{2})?$/.exec(rawYear);
    const year = ym ? Number(ym[1]) : null;
    const monthNum = ym && ym[2] ? Number(ym[2]) : null;
    const month = monthNum != null && monthNum >= 1 && monthNum <= 12 ? monthNum : null;
    const tags =
      iTags >= 0
        ? (row[iTags] ?? '')
            .split(/[|;]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
    seeds.push({ title, artist, year, month, tags, line: r + 1 });
  }
  return seeds;
}

// ---------------------------------------------------------------------------
// 照合
// ---------------------------------------------------------------------------

/**
 * 照合用のキー。全角/半角・大文字小文字・記号・feat. 表記の揺れを吸収する。
 * 日本語楽曲では「〜」「･」「(Remastered)」などの差分が頻出するため必須。
 */
export function normalizeKey(s) {
  return (s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\((?:feat|ft|with)\.?[^)]*\)/g, '')
    .replace(/\[(?:feat|ft|with)\.?[^\]]*\]/g, '')
    .replace(/-\s*(?:remaster(?:ed)?|single version|album version)[^-]*$/i, '')
    .replace(/[［］\[\]（）()「」『』【】]/g, '')
    .replace(/[\s　_~〜–—・･,.'"!?、。！？:;/\\+*&-]/g, '')
    .trim();
}

export function seedKey(seed) {
  return `${normalizeKey(seed.artist)} ${normalizeKey(seed.title)}`;
}

/** 0..1 の類似度（Dice 係数 / bigram）。短い文字列は完全一致で判定する。 */
export function similarity(a, b) {
  const x = normalizeKey(a);
  const y = normalizeKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;
  const bigrams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ma = bigrams(x);
  const mb = bigrams(y);
  let hit = 0;
  for (const [g, n] of ma) hit += Math.min(n, mb.get(g) ?? 0);
  return (2 * hit) / (x.length - 1 + (y.length - 1));
}

/** 候補の中から最も一致するものを選ぶ。閾値未満なら null。 */
export function bestMatch(seed, candidates, threshold = 0.72) {
  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    const score = 0.55 * similarity(seed.title, c.title) + 0.45 * similarity(seed.artist, c.artist);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return bestScore >= threshold ? { candidate: best, score: bestScore } : null;
}

// ---------------------------------------------------------------------------
// 年の決定
// ---------------------------------------------------------------------------

/**
 * 年の採用ルール:
 *   overrides.json > シードCSVの year > Wikipedia > MusicBrainz > iTunes
 *
 * この順序は推測ではなく実測で決めている。人手で検証した J-POP 60曲を正解データ
 * として各ソースの一致率を測った結果（tools/build-packs/audit.mjs, 2026-07-26）:
 *
 *   Wikipedia   回答 90.0%  完全一致 96.3%   ← 外れ2件も「どの版か」の解釈違いで実質誤りなし
 *   MusicBrainz 回答 98.3%  完全一致 84.7%   ← 銀河鉄道999 +24年 など致命的な外れが残る
 *   (release group 経由)    完全一致 94.2%   ← 回答率が86.7%と低く、外れ2件が+33年/+14年
 *
 * よって Wikipedia を自動取得の主ソースとし、MusicBrainz はその補助に降格する。
 * MusicBrainz の recording 検索は原盤ではなくベスト盤・再録音を拾うことがあり、
 * 日本の楽曲では信頼できない（limit を10→50に増やしても84.7%止まりだった）。
 *
 * 人が明示した年（overrides / シードCSV）は引き続き最優先。
 * 自動取得に頼った年は yearConfidence を下げ、答え合わせ画面に注記を出す。
 *
 * iTunes の releaseDate は「その音源が収録された盤」の日付なので、リマスター盤だと
 * 原曲の年からずれる。最後の手段としてのみ使う。
 *
 * なお Wikipedia は発売月も取れるが、ここでは年しか採用しない。月精度を全パックに
 * 広げるとゲームの難易度が大きく変わるため、月はシードCSVでの明示に限る。
 */
export function pickYear({
  override = null,
  seedYear = null,
  wikipediaYear = null,
  musicbrainzYear = null,
  itunesYear = null,
}) {
  const warnings = [];

  if (override != null) {
    if (musicbrainzYear != null && musicbrainzYear !== override) {
      warnings.push(`override ${override} が MusicBrainz の ${musicbrainzYear} と異なります`);
    }
    return { year: override, yearSource: 'manual', yearConfidence: 'high', warnings };
  }

  if (seedYear != null) {
    // 人手の年を採用しつつ、自動取得と食い違ったら見直しの材料として残す
    for (const [name, got] of [
      ['Wikipedia', wikipediaYear],
      ['MusicBrainz', musicbrainzYear],
    ]) {
      if (got == null || got === seedYear) continue;
      const gap = got - seedYear;
      warnings.push(
        Math.abs(gap) >= 5
          ? `シードの ${seedYear} を採用（${name} は ${got} で ${gap > 0 ? '+' : ''}${gap} 年。別録音・ベスト盤を拾っている可能性が高い）`
          : `シードの ${seedYear} を採用（${name} は ${got}。要確認）`,
      );
    }
    return { year: seedYear, yearSource: 'manual', yearConfidence: 'high', warnings };
  }

  if (wikipediaYear != null) {
    if (musicbrainzYear != null && Math.abs(musicbrainzYear - wikipediaYear) >= 5) {
      warnings.push(
        `Wikipedia の ${wikipediaYear} を採用（MusicBrainz は ${musicbrainzYear}。要確認）`,
      );
    }
    return { year: wikipediaYear, yearSource: 'wikipedia', yearConfidence: 'high', warnings };
  }

  if (musicbrainzYear != null) {
    warnings.push(
      `Wikipedia で見つからず、MusicBrainz の ${musicbrainzYear} を採用しました（日本の楽曲では誤りやすいので要目視確認）`,
    );
    return { year: musicbrainzYear, yearSource: 'musicbrainz', yearConfidence: 'low', warnings };
  }

  if (itunesYear != null) {
    warnings.push('Wikipedia / MusicBrainz で見つからず、iTunes の年を採用しました（要目視確認）');
    return { year: itunesYear, yearSource: 'itunes', yearConfidence: 'low', warnings };
  }

  return { year: null, yearSource: null, yearConfidence: 'low', warnings: ['年を決定できませんでした'] };
}

/** "1985-04-24" / "1985" / "" -> 1985 | null */
export function yearOf(dateish) {
  const m = /^(\d{4})/.exec(String(dateish ?? '').trim());
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------
// レポート
// ---------------------------------------------------------------------------

/** 10年刻みのヒストグラム。偏りを目で確認するため（§3.2）。 */
export function decadeHistogram(tracks) {
  const bins = new Map();
  for (const t of tracks) {
    const d = Math.floor(t.year / 10) * 10;
    bins.set(d, (bins.get(d) ?? 0) + 1);
  }
  return [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([decade, count]) => ({ decade, count }));
}

export function formatReport(pack, warnings, missing) {
  const hist = decadeHistogram(pack.tracks);
  const max = Math.max(1, ...hist.map((h) => h.count));
  const lines = [];
  lines.push(`# パックレポート: ${pack.id}`);
  lines.push('');
  lines.push(`- 曲数: ${pack.tracks.length}`);
  lines.push(`- 年の範囲: ${pack.yearRange[0]}–${pack.yearRange[1]}`);
  const byProvider = { preview: 0, spotify: 0, youtube: 0, appleMusic: 0 };
  for (const t of pack.tracks) {
    for (const k of Object.keys(byProvider)) if (t.sources[k]) byProvider[k]++;
  }
  lines.push(
    `- 音源: preview ${byProvider.preview} / youtube ${byProvider.youtube} / spotify ${byProvider.spotify} / appleMusic ${byProvider.appleMusic}`,
  );
  const low = pack.tracks.filter((t) => t.yearConfidence === 'low');
  lines.push(`- 年の信頼度 low: ${low.length} 曲`);
  lines.push('');
  lines.push('## 年代分布');
  lines.push('');
  lines.push('```');
  for (const { decade, count } of hist) {
    lines.push(`${decade}s ${'█'.repeat(Math.round((count / max) * 40)).padEnd(40)} ${count}`);
  }
  lines.push('```');

  if (low.length > 0) {
    lines.push('');
    lines.push('## 要確認（年の信頼度が low）');
    lines.push('');
    for (const t of low) lines.push(`- ${t.year} ${t.artist} — ${t.title} (${t.yearSource})`);
  }
  if (warnings.length > 0) {
    lines.push('');
    lines.push('## 警告');
    lines.push('');
    for (const w of warnings) lines.push(`- ${w}`);
  }
  if (missing.length > 0) {
    lines.push('');
    lines.push('## 取り込めなかった曲');
    lines.push('');
    for (const m of missing) lines.push(`- ${m.artist} — ${m.title}: ${m.reason}`);
  }
  lines.push('');
  return lines.join('\n');
}

/** 出力の安定性のため、年→アーティスト→曲名で並べる。差分が読みやすくなる。 */
export function sortTracks(tracks) {
  return [...tracks].sort(
    (a, b) =>
      a.year - b.year ||
      a.artist.localeCompare(b.artist, 'ja') ||
      a.title.localeCompare(b.title, 'ja'),
  );
}

/**
 * パックの色相。明示指定が無ければIDから決定的に割り当てる。
 * 黄金角で刻むので、パックが増えても色が近づきにくい。
 */
export function packHue(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return Math.round((h % 360) * 0.618 + (h % 97)) % 360;
}

export function buildPack({ id, name, locale, version, tracks, themeHue = null }) {
  const sorted = sortTracks(tracks);
  const years = sorted.map((t) => t.year);
  return {
    id,
    name,
    locale,
    version,
    yearRange: [Math.min(...years), Math.max(...years)],
    theme: { hue: themeHue ?? packHue(id) },
    tracks: sorted,
  };
}
