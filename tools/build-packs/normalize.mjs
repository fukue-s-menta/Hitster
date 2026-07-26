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
  const iHint = header.indexOf('yearhint');
  const iWork = header.indexOf('work');
  const iTags = header.indexOf('tags');
  if (iTitle < 0 || iArtist < 0) {
    throw new Error('シードCSVに title / artist 列が必要です');
  }

  const seeds = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    // 列数がヘッダと違う行は捨てずに落とす。改行が1つ抜けて2曲が1行に混ざると、
    // 片方が丸ごと消えたうえ残った方の列がずれるが、値としては読めてしまうため
    // 生成も検証も素通りする。実際にそれで1曲が4コミットのあいだ失われていた。
    if (row.length !== header.length) {
      throw new Error(
        `シードCSV ${r + 1}行目: 列が ${row.length} 個（ヘッダは ${header.length} 個）。` +
          `改行の抜けや余分なカンマがないか確認してください: ${row.join(',').slice(0, 80)}`,
      );
    }
    const title = (row[iTitle] ?? '').trim();
    const artist = (row[iArtist] ?? '').trim();
    if (!title || !artist) continue;
    // year 列は "1985" でも "2023-04" でもよい。月まで書けば月精度で判定される。
    const rawYear = iYear >= 0 ? (row[iYear] ?? '').trim() : '';
    const ym = /^(\d{4})(?:-(\d{2}))?(?:-\d{2})?$/.exec(rawYear);
    const year = ym ? Number(ym[1]) : null;
    const monthNum = ym && ym[2] ? Number(ym[2]) : null;
    const month = monthNum != null && monthNum >= 1 && monthNum <= 12 ? monthNum : null;
    // yearHint は「正解の年は分からないが、この年のチャートに載っていた」といった
    // 傍証。年そのものには採らず、自動取得した年の妥当性チェックにだけ使う。
    const rawHint = iHint >= 0 ? (row[iHint] ?? '').trim() : '';
    const yearHint = /^\d{4}$/.test(rawHint) ? Number(rawHint) : null;
    const tags =
      iTags >= 0
        ? (row[iTags] ?? '')
            .split(/[|;]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
    // work は「その曲が使われた作品名」。アニソンで申告の2つめに使う。
    const work = iWork >= 0 ? (row[iWork] ?? '').trim() : '';
    seeds.push({ title, artist, year, month, yearHint, work, tags, line: r + 1 });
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
 *   overrides.json > シードCSVの year > Wikipedia と MusicBrainz シングルの合意
 *
 * この順序は推測ではなく実測で決めている。人手で検証した年を正解データとみなして
 * 各ソースの一致率を測った（tools/build-packs/audit.mjs, 2026-07-26）。
 *
 *   J-POP 60曲            回答     完全一致
 *     Wikipedia           90.0%     96.3%   外れ2件も「どの版か」の解釈違いで実質誤りなし
 *     MB シングル         86.7%     94.2%
 *     MB レコーディング   98.3%     84.7%   銀河鉄道999 +24年 など致命的な外れが残る
 *
 *   アニソン 60曲         回答     完全一致
 *     Wikipedia           60.0%     94.4%   曲単独の記事が無く、作品の記事に載るため回答率が落ちる
 *     MB シングル         50.0%     96.7%
 *     MB レコーディング   90.0%     57.4%   使い物にならない
 *
 * ここで効いたのは一致率そのものより「どの曲を外すか」だった。Wikipedia と
 * MB シングルが両方答えた27曲のうち、**一致した24曲は全て正解、食い違った3曲は
 * 必ずどちらかが誤り**（となりのトトロ: MB 2000／Wiki 1988、じゃじゃ馬にさせないで:
 * MB 1989／Wiki 2007、ハヤテのごとく!: MB 2007／Wiki 2009）。
 *
 * よって多数決や優先順位で片方を選ぶのではなく、
 *
 *   一致 → 採用（high）／片方だけ回答 → 採用（medium）／食い違い → 採用しない
 *
 * とする。捨てた曲はレポートに両方の年を並べて出すので、人が overrides.json か
 * シードCSVに正解を書けば次回から入る。推測で埋めるより、抜ける方を選ぶ。
 *
 * MB レコーディング検索と iTunes は年の決定には使わない。前者は原盤ではなく
 * ベスト盤・再録音を拾い（アニソンで完全一致 57.4%）、後者の releaseDate は
 * 「その音源が収録された盤」の日付なので、リマスター盤だと原曲の年からずれる。
 * 参考値として警告に出すだけに留める。
 *
 * 人が明示した年（overrides / シードCSV）は引き続き最優先。
 *
 * yearHint は「正解は分からないが、この年のチャートに載っていた」という傍証。
 * 年間チャートは前年12月発売の曲を翌年に押し上げるので、[hint-1, hint] を窓とし、
 * そこから外れた候補は最初から除外する。ベスト盤・再録音を拾った年は窓の外に
 * 落ちるので、これだけで自動取得の事故の大半を機械的に弾ける。
 *
 * なお Wikipedia は発売月も取れるが、ここでは年しか採用しない。月精度を全パックに
 * 広げるとゲームの難易度が大きく変わるため、月はシードCSVでの明示に限る。
 */
export function pickYear({
  override = null,
  seedYear = null,
  yearHint = null,
  wikipediaYear = null,
  singleYear = null,
  recordingYear = null,
  itunesYear = null,
}) {
  const warnings = [];
  /** 年の決定に使うソース。信用できないものはここに入れない。 */
  const all = [
    ['Wikipedia', wikipediaYear, 'wikipedia'],
    ['MusicBrainz シングル', singleYear, 'musicbrainz'],
  ].filter(([, y]) => y != null);

  if (override != null) {
    for (const [name, got] of all) {
      if (got !== override) warnings.push(`override ${override} が ${name} の ${got} と異なります`);
    }
    return { year: override, yearSource: 'manual', yearConfidence: 'high', warnings };
  }

  if (seedYear != null) {
    // 人手の年を採用しつつ、自動取得と食い違ったら見直しの材料として残す
    for (const [name, got] of all) {
      if (got === seedYear) continue;
      const gap = got - seedYear;
      warnings.push(
        Math.abs(gap) >= 5
          ? `シードの ${seedYear} を採用（${name} は ${got} で ${gap > 0 ? '+' : ''}${gap} 年。別録音・ベスト盤を拾っている可能性が高い）`
          : `シードの ${seedYear} を採用（${name} は ${got}。要確認）`,
      );
    }
    return { year: seedYear, yearSource: 'manual', yearConfidence: 'high', warnings };
  }

  // ここから先は自動取得だけが頼り。傍証の窓から外れた候補はまず落とす。
  const inWindow = ([, y]) => yearHint == null || (y >= yearHint - 1 && y <= yearHint);
  const voters = all.filter(inWindow);
  for (const [name, y] of all.filter((v) => !inWindow(v))) {
    warnings.push(`${name} の ${y} は ${yearHint}年のチャートと合わないため使いません`);
  }

  if (voters.length === 2) {
    const [[, a, source], [, b]] = voters;
    if (a === b) return { year: a, yearSource: source, yearConfidence: 'high', warnings };
    // 実測では食い違ったとき必ずどちらかが誤りだった。どちらが正しいかは
    // 機械には決められないので、推測せずに人へ回す。
    warnings.push(
      `Wikipedia は ${wikipediaYear}、MusicBrainz シングルは ${singleYear} で食い違うため採用しません。` +
        'overrides.json かシードCSVに正しい年を書いてください',
    );
    return { year: null, yearSource: null, yearConfidence: 'low', warnings };
  }

  if (voters.length === 1) {
    const [[name, year, source]] = voters;
    const other = source === 'wikipedia' ? 'MusicBrainz シングル' : 'Wikipedia';
    warnings.push(
      yearHint == null
        ? `${other} で確認が取れず、${name} の ${year} だけで採用しました`
        : `${other} で確認が取れませんでしたが、${name} の ${year} は ${yearHint}年のチャートと整合するため採用しました`,
    );
    return { year, yearSource: source, yearConfidence: 'medium', warnings };
  }

  const hints = [
    recordingYear != null ? `MusicBrainz レコーディングは ${recordingYear}` : null,
    itunesYear != null ? `iTunes は ${itunesYear}` : null,
  ].filter(Boolean);
  warnings.push(
    hints.length > 0
      ? `年を決定できませんでした（参考: ${hints.join('、')}。いずれも原盤とは限らないため採用しません）`
      : '年を決定できませんでした',
  );
  return { year: null, yearSource: null, yearConfidence: 'low', warnings };
}

/**
 * 発売月の妥当性チェック。年が一致しているのに月が食い違う場合だけ警告する。
 * iTunes の releaseDate は「その音源が収録された盤」の日付なので月も当てにならない。
 * あくまで人が書いた月を見直すためのヒントとして扱い、採用はしない。
 */
export function checkMonth({ seedYear = null, seedMonth = null, itunesDate = null }) {
  if (seedMonth == null || !itunesDate) return [];
  const m = /^(\d{4})-(\d{2})/.exec(itunesDate);
  if (!m) return [];
  if (Number(m[1]) !== seedYear) return [];
  const itunesMonth = Number(m[2]);
  if (itunesMonth === seedMonth) return [];
  return [
    `発売月 ${seedMonth}月 は iTunes の ${itunesMonth}月 と異なります（配信/CD/収録盤の違いかもしれません。要確認）`,
  ];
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
  const byConfidence = (c) => pack.tracks.filter((t) => t.yearConfidence === c);
  const unverified = [...byConfidence('medium'), ...byConfidence('low')];
  lines.push(
    `- 年の裏取り: high ${byConfidence('high').length} / medium ${byConfidence('medium').length} / low ${byConfidence('low').length} 曲`,
  );
  lines.push('');
  lines.push('## 年代分布');
  lines.push('');
  lines.push('```');
  for (const { decade, count } of hist) {
    lines.push(`${decade}s ${'█'.repeat(Math.round((count / max) * 40)).padEnd(40)} ${count}`);
  }
  lines.push('```');

  if (unverified.length > 0) {
    lines.push('');
    lines.push('## 要確認（1つのソースでしか裏が取れていない年）');
    lines.push('');
    for (const t of unverified) {
      lines.push(`- ${t.year} ${t.artist} — ${t.title} (${t.yearSource}, ${t.yearConfidence})`);
    }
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
    // 年さえ分かれば入る曲は、シードCSVにそのまま貼れる形で並べておく
    const fixable = missing.filter((m) => m.year == null);
    if (fixable.length > 0) {
      lines.push('');
      lines.push('年を調べて、この行の `year` を埋めてシードCSVに戻せば次回から入ります。');
      lines.push('');
      lines.push('```csv');
      lines.push('title,artist,year,yearHint,tags');
      for (const m of fixable) {
        lines.push(`${m.title},${m.artist},,${m.yearHint ?? ''},${(m.tags ?? []).join('|')}`);
      }
      lines.push('```');
    }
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
