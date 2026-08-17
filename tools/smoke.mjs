/**
 * ブラウザでの通し確認。
 *   1. 4人で1ゲームを最後まで進められるか
 *   2. 答え合わせ前に、出題中の曲の情報が DOM に出ていないか
 *   3. 手番を進めるボタンが、どの段階でも画面上の同じ位置に出るか
 *   4. 再生中につけた置き場所の目星が、配置画面へ引き継がれるか
 *   5. カウントダウンありでも play() がタップの有効期間中に呼ばれているか
 *
 * 実行:
 *   npm run build
 *   npx vite preview --port 4173 &
 *   node tools/smoke.mjs [url]
 *
 * ブラウザの実体は PLAYWRIGHT_CHROMIUM で上書きできる。
 */
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173/Hitster/';
const errors = [];

/** 再生の検証に使う無音の WAV（8kHz・モノラル・16bit）。 */
function silentWav(seconds) {
  const rate = 8000;
  const samples = rate * seconds;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); // fmt チャンクの長さ
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // モノラル
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); // バイト毎秒
  buf.writeUInt16LE(2, 32); // ブロックサイズ
  buf.writeUInt16LE(16, 34); // ビット深度
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

const pack = JSON.parse(await readFile('public/packs/jpop-showa-reiwa.json', 'utf8'));
const byId = new Map(pack.tracks.map((t) => [t.id, t]));

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {},
);
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
// アートワークとプレビュー音源は Apple の CDN から取る。閉じたネットワークでは
// 取得できないが、それはアプリの不具合ではないので無視する。
const EXTERNAL_HOSTS = /mzstatic\.com|itunes\.apple\.com|audio-ssl\.itunes/;
const isBlockedExternal = (s) =>
  EXTERNAL_HOSTS.test(s) || /ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_CONNECTION_FAILED/.test(s);

page.on('console', (m) => {
  if (m.type() === 'error' && !isBlockedExternal(m.text())) errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('response', (r) => {
  if (r.status() >= 400 && !isBlockedExternal(r.url())) errors.push(`http ${r.status()} ${r.url()}`);
});
page.on('requestfailed', (r) => {
  if (!isBlockedExternal(r.url())) errors.push(`requestfailed ${r.url()}`);
});

await page.goto(BASE, { waitUntil: 'networkidle' });
console.log('title:', await page.title());

await page.getByRole('button', { name: '新しいゲームを始める' }).click();
await page.waitForSelector('text=ゲームの設定');

for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '＋ プレイヤーを追加' }).click();
const nameInputs = page.locator('input[type="text"]');
for (const [i, n] of ['あきら', 'ひろ', 'まや', 'けん'].entries()) await nameInputs.nth(i).fill(n);

await page.locator('#target').fill('5');
await page.locator('#clip').fill('10');
await page.locator('#delay').fill('0');

// パックがプレビュー音源を持つと既定は preview になる。選択肢として出ていることは
// 確認しつつ、テスト自体は外部CDNに依存しない「手動再生」で走らせる。
const previewChoice = page.locator('.choice__item', { hasText: '30秒プレビュー' }).first();
console.log('preview provider selectable:', await previewChoice.isEnabled());
const manualChoice = page.locator('.choice__item', { hasText: '手動再生' }).first();
await manualChoice.click();
if ((await manualChoice.getAttribute('aria-pressed')) !== 'true') {
  errors.push('手動再生プロバイダを選択できなかった');
}

await page.getByRole('button', { name: 'ゲーム開始' }).click();
await page.waitForSelector('text=端末を渡してください');

/** 保存された状態から「今出題中の曲」を読み、その情報が画面に出ていないか調べる。 */
async function assertNoSpoiler(where) {
  const raw = await page.evaluate(() => localStorage.getItem('yearline.game'));
  if (!raw) return;
  const { game } = JSON.parse(raw);
  const id = game?.turn?.currentTrackId;
  const track = id ? byId.get(id) : null;
  if (!track) return;

  const text = await page.locator('body').innerText();
  const html = await page.content();
  for (const [label, value] of [
    ['曲名', track.title],
    ['アーティスト名', track.artist],
  ]) {
    if (text.includes(value)) errors.push(`${where}: ${label}「${value}」が画面に見えている`);
    else if (html.includes(value)) errors.push(`${where}: ${label}「${value}」が DOM に載っている`);
  }
  // 年は既に公開済みのカードにも出るので、どのタイムラインにも無い年だけを検査する。
  const shown = new Set(
    [...game.players.flatMap((p) => p.timeline), ...(game.sharedTimeline ?? [])]
      .map((tid) => byId.get(tid)?.year)
      .filter(Boolean),
  );
  if (!shown.has(track.year) && text.includes(String(track.year))) {
    errors.push(`${where}: 発売年 ${track.year} が画面に見えている`);
  }
}

const seen = { steal: 0, reveal: 0, freeCard: 0, skip: 0, handoff: 0, secondLabels: new Set() };
let turns = 0;
let finished = false;
/** 再生中の目星が配置画面へ引き継がれるかの確認状況 */
const plan = { checked: false, carried: false };
// 配置画面の判定はボタンで行う。本文の言い回しは目星の有無で変わるため。
const placeButton = page.getByRole('button', { name: /^(ここに置く|位置を選んでください)$/ });

/**
 * 手番を進めるボタンの位置を段階ごとに記録する。段階によって位置が動くと、
 * 進めるたびに押す場所を探すことになるので、同じ座標に出ることを確かめる。
 */
const actionBar = page.locator('.actionbar button');
const barPos = new Map();
async function recordActionBar() {
  if (!(await actionBar.count())) return;
  const phase = await page.evaluate(
    () => JSON.parse(localStorage.getItem('yearline.game') ?? '{}')?.game?.turn?.phase ?? 'handoff',
  );
  if (barPos.has(phase)) return;
  const box = await actionBar.boundingBox();
  if (box) barPos.set(phase, Math.round(box.y));
}

for (turns = 0; turns < 900; turns++) {
  await recordActionBar();
  if (await page.getByRole('button', { name: 'もう一度遊ぶ' }).count()) {
    finished = true;
    break;
  }
  if (await page.getByText('端末を渡してください').count()) {
    seen.handoff++;
    await page.getByRole('button', { name: '準備できた' }).click();
    continue;
  }
  if (await page.getByRole('button', { name: '▶ 曲を流す' }).count()) {
    if (turns < 40) await assertNoSpoiler('DJ画面(再生前)');
    if (seen.freeCard === 0) {
      const free = page.getByRole('button', { name: /がもらう$/ }).first();
      if (await free.count()) {
        await free.click();
        seen.freeCard++;
        continue;
      }
    }
    if (seen.skip === 0) {
      const skip = page.getByRole('button', { name: /この曲をスキップ/ });
      if ((await skip.count()) && (await skip.isEnabled())) {
        await skip.click();
        seen.skip++;
        continue;
      }
    }
    await page.getByRole('button', { name: '▶ 曲を流す' }).click();
    if (turns < 40) await assertNoSpoiler('DJ画面(再生中)');

    // 再生中にタイムラインで目星をつけられ、それが配置画面へ引き継がれるか。
    // 一度確かめれば十分なので最初の手番だけ。
    let planned = false;
    if (!plan.checked) {
      const djSlots = page.locator('.timeline .slot:not([disabled])');
      if ((await djSlots.count()) > 0) {
        await djSlots.first().click();
        planned = (await djSlots.first().getAttribute('aria-pressed')) === 'true';
        if (!planned) errors.push('再生中のタイムラインで位置を選べなかった');
        plan.checked = true;
      }
    }

    await page.getByRole('button', { name: '■ ここまでにする' }).click();

    if (planned) {
      await placeButton.waitFor();
      const placeSlot = page.locator('.timeline .slot').first();
      if ((await placeSlot.getAttribute('aria-pressed')) !== 'true') {
        errors.push('再生中につけた目星が配置画面に引き継がれていない');
      } else {
        plan.carried = true;
      }
    }
    continue;
  }
  if (await placeButton.count()) {
    if (turns < 40) await assertNoSpoiler('配置画面');
    const slots = page.locator('.timeline .slot:not([disabled])');
    await slots.nth(Math.floor(Math.random() * (await slots.count()))).click();
    await placeButton.click();
    continue;
  }
  if (await page.getByText('HITSTER! できます').count()) {
    if (turns < 40) await assertNoSpoiler('スティール画面');
    seen.steal++;
    if (seen.steal % 3 === 1) {
      const declare = page.getByRole('button', { name: /が HITSTER!/ }).first();
      if (await declare.count()) {
        await declare.click();
        const slots = page.locator('.timeline .slot:not([disabled])');
        await slots.nth(Math.floor(Math.random() * (await slots.count()))).click();
        const bet = page.getByRole('button', { name: /ここに賭ける/ });
        if (await bet.isEnabled()) await bet.click();
        else await page.getByRole('button', { name: 'やめる' }).click();
      }
    }
    await page.getByRole('button', { name: '答え合わせへ' }).click();
    continue;
  }
  if (await page.getByRole('button', { name: '結果を確定する' }).count()) {
    seen.reveal++;
    // 申告の2つめはアーティスト名だったり作品名だったりする（曲による）。
    // ボタンの読み上げ名には値（曲名など）も含まれるので、前方一致で拾う。
    const second = page.getByRole('button', { name: /(アーティスト名|作品名)を言えた/ });
    if (seen.reveal % 2 === 0 && (await page.getByRole('button', { name: /曲名を言えた/ }).count())) {
      await page.getByRole('button', { name: /曲名を言えた/ }).click();
      await second.click();
      seen.secondLabels.add((await second.innerText()).split('\n')[0]);
    }
    await page.getByRole('button', { name: '結果を確定する' }).click();
    continue;
  }

  const next = page.getByRole('button', { name: /^(次の手番へ|結果を見る|配置に進む)$/ });
  if (await next.count()) {
    await next.first().click();
    continue;
  }

  // 画面遷移の途中かもしれないので、少し待ってから判定する
  try {
    await page.getByRole('button', { name: 'もう一度遊ぶ' }).waitFor({ timeout: 2000 });
    finished = true;
    break;
  } catch {
    errors.push(`進行不能:\n${(await page.locator('.screen').innerText()).slice(0, 400)}`);
    break;
  }
}

console.log('--- 統計 ---', { turns, finished, ...seen, secondLabels: [...seen.secondLabels] });
if (!plan.carried) errors.push('再生中に目星をつける導線を確認できなかった');
// 申告の導線を一度も通っていなければ、検査そのものが空振りしている
if (seen.secondLabels.size === 0) errors.push('申告（曲名・2つめ）の導線を一度も確認できなかった');

const tops = [...barPos.values()];
console.log('--- 進めるボタンの位置 ---', Object.fromEntries(barPos));
if (barPos.size < 4) {
  errors.push(`進めるボタンの位置を ${barPos.size} 段階でしか確認できなかった`);
} else if (Math.max(...tops) - Math.min(...tops) > 0) {
  errors.push(
    `進めるボタンの位置が段階によって ${Math.max(...tops) - Math.min(...tops)}px ずれている: ` +
      JSON.stringify(Object.fromEntries(barPos)),
  );
}
if (finished) {
  const t = await page.locator('.screen').innerText();
  console.log('--- 結果画面(冒頭) ---\n' + t.split('\n').slice(0, 6).join('\n'));
  console.log('流れた曲の一覧:', t.includes('流れた曲') ? 'あり' : 'なし');
} else {
  errors.push('ゲームが終局まで到達しなかった');
}

await page.screenshot({ path: 'smoke-result.png', fullPage: true });

// ---------------------------------------------------------------------------
// カウントダウンありの再生が自動再生ポリシーに弾かれないか
//
// ブラウザは play() を呼んだ瞬間にユーザー操作の有効期間内かどうかを見る。
// テスト用の Chromium は自動再生を許可して起動するので「鳴ったかどうか」では
// 検証にならない。代わりに play() を包んで navigator.userActivation.isActive を
// 記録し、ブラウザが見ているのと同じ条件を直接確かめる。
//
// あわせて、カウントダウンの間は音が出せない状態のままであることも見る。
// 解錠の再生はタップの瞬間に始まってしまうので、消音が解けていれば
// 「曲を流すを押した瞬間に鳴る」ことになる。
// 音源は Apple の CDN にあり閉じたネットワークでは取れないので、ここだけは
// ローカルで作った無音の WAV に差し替えて、要素が実際に読み込める状態にする。
// ---------------------------------------------------------------------------
const probe = await browser.newPage({ viewport: { width: 390, height: 844 } });
await probe.route(/audio-ssl\.itunes|AudioPreview/, (route) =>
  route.fulfill({ contentType: 'audio/wav', body: silentWav(40) }),
);
await probe.addInitScript(() => {
  window.__plays = [];
  // new Audio() の要素は DOM に付かないので、play() を通ったものを控えておく。
  window.__els = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    window.__plays.push({ active: navigator.userActivation?.isActive ?? null, muted: this.muted });
    if (!window.__els.includes(this)) window.__els.push(this);
    return play.apply(this, args);
  };
});
await probe.goto(BASE, { waitUntil: 'networkidle' });
await probe.getByRole('button', { name: '新しいゲームを始める' }).click();
await probe.waitForSelector('text=ゲームの設定');
await probe.locator('#delay').fill('2');

const preview = probe.locator('.choice__item', { hasText: '30秒プレビュー' }).first();
if (await preview.isEnabled()) {
  await preview.click();
  await probe.getByRole('button', { name: 'ゲーム開始' }).click();
  await probe.getByRole('button', { name: '準備できた' }).click();
  await probe.getByRole('button', { name: '▶ 曲を流す' }).click();

  const plays = await probe.evaluate(() => window.__plays);
  if (plays.length === 0) {
    errors.push('カウントダウン開始時に play() が呼ばれていない（自動再生ポリシーに弾かれる）');
  } else if (!plays[0].active) {
    errors.push('最初の play() がタップの有効期間外だった（自動再生ポリシーに弾かれる）');
  } else if (!plays[0].muted) {
    errors.push('解錠の再生が消音になっていない（曲の頭が漏れる）');
  }
  console.log('解錠の再生:', JSON.stringify(plays[0] ?? null));

  // カウントダウンが終わるまで音が出ていないこと。
  // 解錠の再生を止めそこねると「押した瞬間に曲が流れる」ことになる。
  await probe.waitForTimeout(900);
  const stillCounting = (await probe.locator('.clock--countdown').count()) > 0;
  // 「鳴っていない」ではなく「鳴らせない状態である」ことを見る。解錠の再生は
  // pause() を取りこぼすことがあるので、消音が解けている時点で漏れる余地がある。
  const loud = await probe.evaluate(() =>
    window.__els
      .filter((a) => !a.muted && a.volume > 0)
      .map((a) => ({ paused: a.paused, currentTime: a.currentTime, volume: a.volume })),
  );
  if (!stillCounting) {
    errors.push('カウントダウンが 1 秒足らずで終わっている（秒数の刻みがおかしい）');
  }
  if (loud.length) {
    errors.push(`カウントダウン中に <audio> の消音が解けている: ${JSON.stringify(loud)}`);
  }
  console.log('カウントダウン中の再生:', JSON.stringify({ stillCounting, loud }));

  // 逆に、カウントダウンが終わったら音を出しにいっていること。
  // 「鳴ったか」は音源が取れるかに左右されるので、消音を解いた play() が
  // カウントダウンの後に呼ばれたかで見る。
  if (plays.length > 1) {
    errors.push(`カウントダウン中に play() が ${plays.length} 回呼ばれている`);
  }
  await probe.waitForTimeout(1600);
  const after = await probe.evaluate(() => ({
    plays: window.__plays,
    els: window.__els.map((a) => ({ paused: a.paused, muted: a.muted, currentTime: a.currentTime })),
  }));
  if (!after.plays.slice(1).some((p) => !p.muted)) {
    errors.push(`カウントダウンが終わっても消音を解いた play() が無い: ${JSON.stringify(after.plays)}`);
  }
  if (!after.els.some((a) => !a.paused && !a.muted && a.currentTime > 0)) {
    errors.push(`カウントダウンが終わっても曲が鳴っていない: ${JSON.stringify(after.els)}`);
  }
  console.log('カウントダウン後の再生:', JSON.stringify(after));
} else {
  console.log('解錠の再生: プレビュー音源が無いため未検証');
}

await browser.close();

if (errors.length) {
  console.log('\n=== ERRORS ===');
  for (const e of [...new Set(errors)]) console.log('-', e);
  process.exit(1);
}
console.log('\nOK: エラーなし');
