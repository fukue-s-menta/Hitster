/**
 * 効果音。音源ファイルは持たず Web Audio で合成する。
 * 権利の心配が無く、バンドルも増えず、オフラインでも鳴る。
 *
 * 曲の再生は <audio> 要素、効果音は Web Audio と経路が分かれているので互いに
 * 干渉しない。鳴らすタイミングも、カウントダウン中と答え合わせ後だけに絞ってあり、
 * 曲が流れている最中には重ならない。
 */

const KEY = 'yearline.sfx';

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!ctx) ctx = new Ctor();
    // 自動再生ポリシーで suspended のまま作られることがある。
    // 呼び出しは必ずユーザー操作の後なので、ここで起こしてよい。
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function isSfxEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSfxEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* プライベートブラウジングでは黙って諦める */
  }
}

interface ToneOptions {
  freq: number;
  /** 発音開始（秒、now からの相対） */
  at?: number;
  duration?: number;
  type?: OscillatorType;
  gain?: number;
}

function tone(ac: AudioContext, { freq, at = 0, duration = 0.12, type = 'sine', gain = 0.14 }: ToneOptions) {
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  // 直接 0→1 にするとプチッと鳴るので、短いアタックとディケイを付ける
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function play(fn: (ac: AudioContext) => void): void {
  if (!isSfxEnabled()) return;
  const ac = context();
  if (!ac) return;
  try {
    fn(ac);
  } catch {
    /* 対応していない環境では鳴らさないだけ */
  }
}

export const sfx = {
  /** カウントダウンの刻み */
  tick: () => play((ac) => tone(ac, { freq: 660, duration: 0.07, gain: 0.08 })),

  /** カウントダウンの最後、曲が始まる合図 */
  go: () => play((ac) => tone(ac, { freq: 990, duration: 0.16, gain: 0.11 })),

  /** カードをめくる */
  flip: () =>
    play((ac) => {
      tone(ac, { freq: 320, duration: 0.06, type: 'triangle', gain: 0.07 });
      tone(ac, { freq: 480, at: 0.05, duration: 0.08, type: 'triangle', gain: 0.06 });
    }),

  /** 正解。上行する三和音。 */
  correct: () =>
    play((ac) => {
      tone(ac, { freq: 523.25, at: 0, duration: 0.14 });
      tone(ac, { freq: 659.25, at: 0.09, duration: 0.14 });
      tone(ac, { freq: 783.99, at: 0.18, duration: 0.26 });
    }),

  /** 不正解。下行する短二度。 */
  wrong: () =>
    play((ac) => {
      tone(ac, { freq: 233.08, at: 0, duration: 0.18, type: 'square', gain: 0.08 });
      tone(ac, { freq: 174.61, at: 0.12, duration: 0.34, type: 'square', gain: 0.08 });
    }),

  /** カードを獲得した */
  gain: () =>
    play((ac) => {
      tone(ac, { freq: 880, at: 0, duration: 0.1, gain: 0.1 });
      tone(ac, { freq: 1318.51, at: 0.08, duration: 0.2, gain: 0.09 });
    }),
};
