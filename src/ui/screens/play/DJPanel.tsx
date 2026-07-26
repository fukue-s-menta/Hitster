import { useEffect, useRef, type ReactNode } from 'react';

import { FREE_CARD_COST, SKIP_COST, modeRules } from '../../../game/rules';
import type { GameState } from '../../../game/types';
import type { Playback } from '../../../playback/usePlayback';
import { providerInfo } from '../../../playback/providers';
import type { FaceDownSupport } from '../../../playback/useFaceDown';
import { Notice } from '../../components/Shell';
import { sfx } from '../../../playback/sfx';

export interface DJPanelProps {
  game: GameState;
  playback: Playback;
  activeName: string;
  volume: number;
  muted: boolean;
  onVolume: (v: number) => void;
  onToggleMute: () => void;
  /** 再生開始。エンジンに START_PLAYBACK を送る必要があるので playback.start を直接呼ばない。 */
  onStart: () => void;
  onSkip: () => void;
  onFreeCard: (playerId: string) => void;
  /** 伏せ検知方式のとき */
  faceDown: { support: FaceDownSupport; armed: boolean; enable: () => Promise<boolean> } | null;
  /** 時計の直下に差し込むもの。再生中は置き場所を考えるタイムラインが入る。 */
  plan?: ReactNode;
}

/**
 * DJ画面。曲に関する情報はここに一切出さない。
 * 出るのは「経過秒数」と操作ボタンだけ。
 */
export function DJPanel({
  game,
  playback,
  activeName,
  volume,
  muted,
  onVolume,
  onToggleMute,
  onStart,
  onSkip,
  onFreeCard,
  faceDown,
  plan = null,
}: DJPanelProps) {
  const { config } = game;
  const info = providerInfo(config.provider);

  // カウントダウンの秒が変わるたびに刻む。0 になる瞬間だけ音を変える。
  const lastCount = useRef<number | null>(null);
  useEffect(() => {
    if (playback.status !== 'countdown') {
      lastCount.current = null;
      return;
    }
    if (lastCount.current === playback.countdown) return;
    lastCount.current = playback.countdown;
    if (playback.countdown > 0) sfx.tick();
  }, [playback.status, playback.countdown]);

  useEffect(() => {
    if (playback.status === 'playing') sfx.go();
  }, [playback.status]);
  const rules = modeRules(config.mode);
  const idle = playback.status === 'idle';
  const counting = playback.status === 'countdown';
  const playing = playback.status === 'playing';

  const activeTokens = rules.cooperative
    ? game.sharedTokens
    : (game.players[game.turn.activePlayerIndex]?.tokens ?? 0);

  const freeCardCandidates = config.tokensEnabled
    ? rules.cooperative
      ? game.sharedTokens >= FREE_CARD_COST
        ? [{ id: game.players[0]?.id ?? '', name: 'チーム' }]
        : []
      : game.players.filter((p) => p.tokens >= FREE_CARD_COST)
    : [];

  return (
    <>
      <div className="panel stack center">
        <p className="muted">この曲を置くのは</p>
        <h2 style={{ margin: 0 }}>{activeName}</h2>
      </div>

      {info.djWarning && <Notice kind="warn">{info.djWarning}</Notice>}
      {playback.error && <Notice kind="error">{playback.error}</Notice>}

      {counting ? (
        <div className="clock clock--countdown" aria-live="polite">
          {playback.countdown}
        </div>
      ) : (
        <>
          <div className="clock" aria-live="off">
            {Math.floor(playback.elapsed)}
            <span style={{ fontSize: '1.25rem', color: 'var(--fg-dim)' }}> / {config.clipSec}秒</span>
          </div>
          <div className="progress">
            <div
              className="progress__bar"
              style={{ width: `${Math.min(100, (playback.elapsed / config.clipSec) * 100)}%` }}
            />
          </div>
        </>
      )}

      {/*
        置き場所を考えるためのタイムライン。時計のすぐ下に置く。曲を聴いている
        間に見るものなので、音量やトークンより先に来ないと画面外に出てしまう。
      */}
      {plan}

      {idle && config.startMode === 'facedown' && faceDown && (
        <FaceDownHint faceDown={faceDown} />
      )}

      {idle ? (
        <button type="button" className="btn btn--primary btn--block btn--lg" onClick={onStart}>
          ▶ 曲を流す
        </button>
      ) : (
        <button
          type="button"
          className="btn btn--block btn--lg"
          onClick={playback.stopEarly}
          disabled={counting}
        >
          ■ ここまでにする
        </button>
      )}

      {config.provider === 'manual' && (
        <Notice kind="info">
          手動再生モードです。DJは山札の一番上の曲を自分の音楽アプリで流してください。アプリは秒数だけ数えます。
        </Notice>
      )}

      <div className="panel stack">
        <div className="row">
          <button
            type="button"
            className="btn btn--ghost"
            aria-label={muted ? 'ミュート解除' : 'ミュート'}
            onClick={onToggleMute}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            aria-label="音量"
            onChange={(e) => onVolume(Number(e.target.value))}
            style={{ flex: 1 }}
          />
        </div>
      </div>

      {config.tokensEnabled && (
        <div className="panel stack">
          <h3>トークンを使う</h3>
          <button
            type="button"
            className="btn btn--block"
            disabled={activeTokens < SKIP_COST}
            onClick={onSkip}
          >
            🪙×{SKIP_COST} この曲をスキップ（{activeName}）
          </button>

          {idle ? (
            freeCardCandidates.length > 0 ? (
              <>
                <p className="muted">
                  🪙×{FREE_CARD_COST} 年を当てずに山札の一番上をもらう（曲が流れる前だけ）
                </p>
                {freeCardCandidates.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="btn btn--block"
                    onClick={() => onFreeCard(p.id)}
                  >
                    {p.name} がもらう
                  </button>
                ))}
              </>
            ) : (
              <p className="muted">
                🪙×{FREE_CARD_COST} の「無条件で1枚もらう」は、トークンが足りるプレイヤーがいません。
              </p>
            )
          ) : (
            <p className="muted">
              🪙×{FREE_CARD_COST} の「無条件で1枚もらう」は、曲が流れる前にしか宣言できません。
            </p>
          )}
        </div>
      )}

      {/*
        外部の音楽アプリに渡す方式だけ注意を出す。preview はアプリ自身が鳴らし、
        画面には曲の情報が一切出ないので伏せる必要がない。むしろ聴きながら
        タイムラインを見て置き場所を考えてほしいので、伏せろとは言わない。
      */}
      {playing && config.provider !== 'manual' && config.provider !== 'preview' && (
        <p className="muted center">端末を伏せるか、画面を他の人に見せないようにしてください。</p>
      )}
    </>
  );
}

function FaceDownHint({
  faceDown,
}: {
  faceDown: { support: FaceDownSupport; armed: boolean; enable: () => Promise<boolean> };
}) {
  if (faceDown.support === 'unsupported') {
    return <Notice kind="warn">この端末は傾き検知に対応していません。ボタンで再生してください。</Notice>;
  }
  if (faceDown.support === 'denied') {
    return <Notice kind="warn">傾きセンサーの利用が許可されませんでした。ボタンで再生してください。</Notice>;
  }
  if (faceDown.armed) {
    return <Notice kind="info">端末を伏せると再生が始まります。</Notice>;
  }
  return (
    <button type="button" className="btn btn--block" onClick={() => void faceDown.enable()}>
      伏せ検知を有効にする
    </button>
  );
}
