import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProviderId, Track } from '../game/types';

export type PlaybackStatus = 'idle' | 'countdown' | 'playing' | 'ended';

export interface PlaybackOptions {
  provider: ProviderId;
  track: Track | null;
  clipSec: number;
  /** カウントダウン秒数。0 なら即再生。 */
  countdownSec: number;
  volume: number;
  muted: boolean;
  onEnded: () => void;
}

export interface Playback {
  status: PlaybackStatus;
  /** 再生開始からの経過秒（カウントダウン中は0） */
  elapsed: number;
  /** カウントダウンの残り秒 */
  countdown: number;
  error: string | null;
  start: () => void;
  stopEarly: () => void;
}

/**
 * 再生の制御。曲情報は一切 DOM に出さない（経過秒だけを返す）。
 *
 * ネタバレ防止のため:
 *  - navigator.mediaSession.metadata には固定文字列しか入れない
 *    （ロック画面や通知に曲名が出てしまうため）
 *  - <audio> に crossorigin を付けない（Web Audio API を使わないので CORS は不要）
 *
 * 自動再生ポリシーへの対処:
 *  ブラウザは play() を呼んだ瞬間がタップ由来かどうかを見る。カウントダウンを
 *  挟むと play() はタイマーの中から呼ばれるため、タップ由来と見なされず弾かれる。
 *  そこでタップの瞬間に消音で一度だけ再生して <audio> を解錠し、カウントダウン後は
 *  同じ要素を鳴らす。解錠を消音で行うのは、曲の頭が漏れないようにするため。
 *  解錠した要素はカウントダウンが終わるまで消音のまま握っておく。途中で消音を
 *  解くと、止めそこねた解錠の再生がそのまま鳴り出す（＝押した瞬間に曲が流れる）。
 */
export function usePlayback(opts: PlaybackOptions): Playback {
  const { provider, track, clipSec, countdownSec, volume, muted, onEnded } = opts;

  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  /** 解錠の再生がまだ止まっていないうちに本再生が始まったかどうか。 */
  const startedRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const teardownAudio = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.onplaying = null;
      a.onended = null;
      a.onerror = null;
      a.pause();
      a.removeAttribute('src');
      a.load();
      audioRef.current = null;
    }
    startedRef.current = false;
  }, []);

  /** 音源をぶら下げた <audio> を作る。まだ再生はしない。 */
  const createAudio = useCallback(
    (url: string) => {
      const audio = new Audio();
      // crossorigin は付けない。付けると CORS プリフライトが必要になり、
      // プレビュー音源は CORS ヘッダを返さないので再生できなくなる。
      audio.preload = 'auto';
      audio.src = url;
      audio.volume = volume;
      audio.muted = muted;
      return audio;
    },
    [muted, volume],
  );

  /** この曲をこのプロバイダで鳴らすなら、その音源URL。鳴らさないなら null。 */
  const previewUrl = provider === 'preview' ? (track?.sources.preview?.url ?? null) : null;

  // 曲が変わったら完全にリセットする
  useEffect(() => {
    clearTimer();
    teardownAudio();
    setStatus('idle');
    setElapsed(0);
    setCountdown(0);
    setError(null);
  }, [track?.id, provider, teardownAudio]);

  useEffect(() => () => {
    clearTimer();
    teardownAudio();
  }, [teardownAudio]);

  // 音量・ミュートの反映。
  // カウントダウン中の <audio> は解錠のために消音で握ってあるだけなので触らない。
  // ここでミュートを解いてしまうと、解錠の再生がそのまま鳴り出す。
  useEffect(() => {
    if (audioRef.current && startedRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.muted = muted;
    }
  }, [volume, muted]);

  const finish = useCallback(() => {
    clearTimer();
    teardownAudio();
    setStatus('ended');
    onEndedRef.current();
  }, [teardownAudio]);

  const beginPlayback = useCallback(() => {
    startedAtRef.current = Date.now();
    setElapsed(0);
    setStatus('playing');

    clearTimer();
    timerRef.current = window.setInterval(() => {
      const sec = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(sec);
      if (sec >= clipSec) finish();
    }, 100);

    if (previewUrl) {
      // start() で解錠済みの要素があればそれを使い回す。作り直すと解錠が無駄になる。
      const audio = audioRef.current ?? createAudio(previewUrl);
      // ここからは本当に鳴らす。解錠中の「鳴り出したら止める」見張りは外す。
      startedRef.current = true;
      audio.onplaying = null;
      audio.muted = muted;
      audio.volume = volume;
      audio.currentTime = 0;
      audio.onerror = () => {
        setError('音源を再生できませんでした。プレビューURLが失効している可能性があります。');
        finish();
      };
      audio.onended = () => finish();
      audioRef.current = audio;
      void audio.play().catch(() => {
        // 解錠のときに読み込みが失敗していると、onerror を付ける前に error が
        // 発火し終えていることがある。その場合は自動再生ではなく音源の問題。
        if (audio.error) {
          setError('音源を再生できませんでした。プレビューURLが失効している可能性があります。');
          finish();
          return;
        }
        setError('再生がブロックされました。もう一度タップしてください。');
        clearTimer();
        startedRef.current = false;
        setStatus('idle');
      });
    }
    // manual プロバイダは音を出さない。DJが自分で流し、アプリは秒数だけ数える。
  }, [clipSec, createAudio, finish, muted, previewUrl, volume]);

  const start = useCallback(() => {
    if (status === 'playing' || status === 'countdown') return;
    setError(null);
    hideTrackFromMediaSession();

    if (countdownSec <= 0) {
      // タップの延長線上で play() を呼ぶので、自動再生ポリシーには引っかからない。
      beginPlayback();
      return;
    }

    // カウントダウンを挟むと play() はタイマーの中から呼ばれることになり、
    // ブラウザからは「タップ由来の再生」に見えなくなって NotAllowedError で
    // 弾かれる。しかも弾かれた後に「もう一度タップ」しても同じ経路を通るので
    // 一生鳴らない。そこでタップの瞬間に一度だけ再生して要素を解錠しておく。
    // 曲が漏れては元も子もないので、解錠は必ず消音で行う。
    if (previewUrl) {
      const audio = createAudio(previewUrl);
      audioRef.current = audio;
      startedRef.current = false;
      // 消音は muted だけに頼らない。iOS は volume の代入を無視するが、
      // 逆に muted の反映が遅れる環境もあるので両方を落としておく。
      audio.muted = true;
      audio.volume = 0;

      // 解錠の再生を「止めそこねる」と、押した瞬間に曲が鳴り出す。
      // play() の直後に pause() を呼んでも取りこぼす実装があり（play() の
      // 解決が実際の再生開始より早い／pause() が後追いで無効化される）、
      // 一度きりの pause() では足りない。本再生が始まるまでは、鳴り出す
      // たびに止め直す見張りを付けておく。
      const hush = () => {
        if (startedRef.current) return;
        audio.pause();
        audio.currentTime = 0;
      };
      audio.onplaying = hush;
      void audio.play().then(hush, () => {
        // 解錠に失敗しても、カウントダウン後の play() で改めて試す。
        // ここで消音を解いてはいけない（beginPlayback が鳴らす直前に戻す）。
      });
    }

    setStatus('countdown');
    setCountdown(countdownSec);
    let left = countdownSec;
    clearTimer();
    timerRef.current = window.setInterval(() => {
      left -= 1;
      setCountdown(left);
      if (left <= 0) {
        clearTimer();
        beginPlayback();
      }
    }, 1000);
  }, [beginPlayback, countdownSec, createAudio, muted, previewUrl, status]);

  const stopEarly = useCallback(() => {
    if (status === 'idle' || status === 'ended') return;
    finish();
  }, [finish, status]);

  return { status, elapsed, countdown, error, start, stopEarly };
}

/**
 * ロック画面・通知・タブのメディア表示に曲名が出ないよう、
 * 固定のメタデータで上書きする。
 */
function hideTrackFromMediaSession(): void {
  const ms = navigator.mediaSession;
  if (!ms || typeof window.MediaMetadata !== 'function') return;
  try {
    ms.metadata = new window.MediaMetadata({ title: '音年表', artist: '', album: '' });
  } catch {
    /* 対応していないブラウザでは何もしない */
  }
}
