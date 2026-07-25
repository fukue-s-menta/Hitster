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
      a.pause();
      a.removeAttribute('src');
      a.load();
      audioRef.current = null;
    }
  }, []);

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

  // 音量・ミュートの反映
  useEffect(() => {
    if (audioRef.current) {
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

    if (provider === 'preview' && track?.sources.preview?.url) {
      const audio = new Audio();
      // crossorigin は付けない。付けると CORS プリフライトが必要になり、
      // プレビュー音源は CORS ヘッダを返さないので再生できなくなる。
      audio.preload = 'auto';
      audio.src = track.sources.preview.url;
      audio.volume = volume;
      audio.muted = muted;
      audio.onerror = () => {
        setError('音源を再生できませんでした。プレビューURLが失効している可能性があります。');
        finish();
      };
      audio.onended = () => finish();
      audioRef.current = audio;
      void audio.play().catch(() => {
        setError('再生がブロックされました。もう一度タップしてください。');
        clearTimer();
        setStatus('idle');
      });
    }
    // manual プロバイダは音を出さない。DJが自分で流し、アプリは秒数だけ数える。
  }, [clipSec, finish, muted, provider, track, volume]);

  const start = useCallback(() => {
    if (status === 'playing' || status === 'countdown') return;
    setError(null);
    hideTrackFromMediaSession();

    if (countdownSec <= 0) {
      beginPlayback();
      return;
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
  }, [beginPlayback, countdownSec, status]);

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
