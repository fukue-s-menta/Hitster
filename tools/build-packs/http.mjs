/** レート制限つき HTTP クライアント。API ごとに1インスタンス作る。 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} opts
 * @param {number} opts.minIntervalMs 連続リクエストの最小間隔
 * @param {string} opts.userAgent MusicBrainz は連絡先入りの UA を要求する
 * @param {number} [opts.maxRetries]
 */
export function createClient({ minIntervalMs, userAgent, maxRetries = 5 }) {
  let last = 0;
  let chain = Promise.resolve();

  async function throttled(fn) {
    // 直列化しないと minIntervalMs が意味を持たない
    const run = chain.then(async () => {
      const wait = last + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      return fn();
    });
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function getJson(url) {
    let attempt = 0;
    for (;;) {
      const res = await throttled(() =>
        fetch(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' } }),
      );
      if (res.ok) return res.json();

      // 403 = レート超過（iTunes）, 503 = MusicBrainz のスロットリング
      const retryable = res.status === 403 || res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
      }
      const backoff = Math.min(60_000, 1000 * 2 ** attempt) + Math.random() * 500;
      attempt++;
      console.warn(`  ${res.status} を受信。${Math.round(backoff)}ms 待って再試行 (${attempt}/${maxRetries})`);
      await sleep(backoff);
    }
  }

  /** プレビューURLの生存確認。 */
  async function isAlive(url) {
    try {
      const res = await throttled(() =>
        fetch(url, { method: 'HEAD', headers: { 'User-Agent': userAgent } }),
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  return { getJson, isAlive };
}
