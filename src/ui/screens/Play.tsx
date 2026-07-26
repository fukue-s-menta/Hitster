import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { activeTimeline, prospectiveRecipient } from '../../game/engine';
import { correctSlots, modeRules, spanOf, spansOf } from '../../game/rules';
import type { Declaration } from '../../game/types';
import { useFaceDown } from '../../playback/useFaceDown';
import { usePlayback } from '../../playback/usePlayback';
import { useRevealedTrack, useStore } from '../../store';
import { PlayerList } from '../components/PlayerList';
import { Shell } from '../components/Shell';
import { DJPanel } from './play/DJPanel';
import { PlacePanel } from './play/PlacePanel';
import { PlanPanel } from './play/PlanPanel';
import { RevealPanel } from './play/RevealPanel';
import { ResolvedPanel } from './play/ResolvedPanel';
import { StealPanel } from './play/StealPanel';

export function Play() {
  const navigate = useNavigate();
  const { game, index, ready, dispatch, undo, canUndo } = useStore();

  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [ackedTurn, setAckedTurn] = useState<string | null>(null);
  /**
   * 置きたい位置。曲を聴いている間に目星をつけ、そのまま配置画面へ引き継ぐ。
   * 曲が流れている最中こそ考えたいので、DJ画面と配置画面で同じ状態を共有する。
   */
  const [plannedSlot, setPlannedSlot] = useState<number | null>(null);

  useEffect(() => {
    if (ready && !game) navigate('/', { replace: true });
  }, [ready, game, navigate]);

  useEffect(() => {
    if (game?.turn.phase === 'finished') navigate('/result', { replace: true });
  }, [game?.turn.phase, navigate]);

  const phase = game?.turn.phase;
  const currentTrackId = game?.turn.currentTrackId ?? null;

  /**
   * 出題中の曲。usePlayback に渡すためだけに取り出す。
   * これを画面に描画してはいけない（描画してよいのは useRevealedTrack が返す方だけ）。
   */
  const secretTrack = useMemo(
    () => (currentTrackId ? (index.get(currentTrackId) ?? null) : null),
    [currentTrackId, index],
  );

  // 出題が変われば目星は捨てる。手番の交代とスキップの両方がこれで拾える。
  useEffect(() => {
    setPlannedSlot(null);
  }, [currentTrackId]);

  const onEnded = useCallback(() => dispatch({ type: 'FINISH_PLAYBACK' }), [dispatch]);

  const playback = usePlayback({
    provider: game?.config.provider ?? 'manual',
    track: secretTrack,
    clipSec: game?.config.clipSec ?? 30,
    countdownSec: game?.config.startMode === 'countdown' ? (game?.config.revealDelaySec ?? 0) : 0,
    volume,
    muted,
    onEnded,
  });

  const startPlayback = useCallback(() => {
    dispatch({ type: 'START_PLAYBACK' });
    playback.start();
  }, [dispatch, playback]);

  const faceDown = useFaceDown(startPlayback);
  const { disarm } = faceDown;
  useEffect(() => {
    if (phase !== 'idle') disarm();
  }, [phase, disarm]);

  const revealedTrack = useRevealedTrack();

  if (!game) return null;

  const rules = modeRules(game.config.mode);
  const timeline = activeTimeline(game);
  const activeName = game.players[game.turn.activePlayerIndex]?.name ?? '';
  const resolvedTurns = game.log.filter((l) => l.t === 'resolve').length;
  const turnKey = `${resolvedTurns}:${game.turn.activePlayerIndex}`;

  const topbar = (
    <button
      type="button"
      className="btn btn--ghost"
      disabled={!canUndo}
      aria-label="1手戻す"
      onClick={() => {
        if (confirm('直前の操作を取り消しますか？')) undo();
      }}
    >
      ↶
    </button>
  );

  // 手番の頭で端末を渡すインタースティシャル（パス&プレイ）
  if (phase === 'idle' && ackedTurn !== turnKey) {
    return (
      <Shell title="端末を渡してください" back="/" actions={topbar}>
        <div className="handoff">
          <p className="muted">次の手番</p>
          <p className="handoff__name">{activeName}</p>
          <p className="muted">
            {rules.cooperative
              ? 'チームのタイムラインに置きます。'
              : `${activeName} さんのタイムラインに置きます。`}
            <br />
            DJ役の人が曲を流してください。
          </p>
          <button
            type="button"
            className="btn btn--primary btn--block btn--lg"
            onClick={() => setAckedTurn(turnKey)}
          >
            準備できた
          </button>
        </div>
      </Shell>
    );
  }

  const body = () => {
    switch (phase) {
      case 'idle':
      case 'playing':
        return (
          <>
            <DJPanel
              game={game}
              playback={playback}
              activeName={activeName}
              volume={volume}
              muted={muted}
              onVolume={setVolume}
              onToggleMute={() => setMuted((v) => !v)}
              onStart={startPlayback}
              onSkip={() => dispatch({ type: 'SKIP_TRACK' })}
              onFreeCard={(playerId) => dispatch({ type: 'CLAIM_FREE_CARD', playerId })}
              faceDown={game.config.startMode === 'facedown' ? faceDown : null}
              // 置き場所を考えられるのは曲を聴いてから。再生前は出さない。
              plan={
                phase === 'playing' ? (
                  <PlanPanel
                    index={index}
                    timeline={timeline}
                    slot={plannedSlot}
                    onSelectSlot={setPlannedSlot}
                  />
                ) : null
              }
            />
            {phase === 'playing' && playback.status !== 'playing' && playback.status !== 'countdown' && (
              <button
                type="button"
                className="btn btn--block"
                onClick={() => dispatch({ type: 'FINISH_PLAYBACK' })}
              >
                配置に進む
              </button>
            )}
          </>
        );

      case 'placing':
        return (
          <PlacePanel
            game={game}
            index={index}
            timeline={timeline}
            activeName={activeName}
            slot={plannedSlot}
            onSelectSlot={setPlannedSlot}
            onPlace={(slotIndex) => dispatch({ type: 'PLACE_CARD', slotIndex })}
          />
        );

      case 'steal_window':
        return (
          <StealPanel
            game={game}
            index={index}
            timeline={timeline}
            activeName={activeName}
            onDeclare={(playerId, slotIndex) =>
              dispatch({ type: 'DECLARE_STEAL', playerId, slotIndex })
            }
            onWithdraw={(playerId) => dispatch({ type: 'WITHDRAW_STEAL', playerId })}
            onClose={() => dispatch({ type: 'CLOSE_STEAL_WINDOW' })}
          />
        );

      case 'revealing': {
        if (!revealedTrack) return null;
        const slots = correctSlots(spansOf(timeline, index), spanOf(revealedTrack));
        const recipient = prospectiveRecipient(game, index);
        return (
          <RevealPanel
            game={game}
            index={index}
            timeline={timeline}
            track={revealedTrack}
            correctSlots={slots}
            placementCorrect={
              game.turn.placementIndex != null && slots.includes(game.turn.placementIndex)
            }
            recipientName={recipient?.name ?? null}
            onResolve={(declaration: Declaration) => dispatch({ type: 'RESOLVE', declaration })}
          />
        );
      }

      case 'resolved':
        return (
          <ResolvedPanel
            game={game}
            track={revealedTrack}
            onNext={() => dispatch({ type: 'NEXT_TURN' })}
          />
        );

      default:
        return null;
    }
  };

  return (
    <Shell title={`${activeName} の番`} back="/" actions={topbar}>
      {body()}
      {(phase === 'idle' || phase === 'playing') && <PlayerList game={game} />}
      <p className="muted center">
        山札 残り {game.deck.length} 枚 / 捨て札 {game.discard.length} 枚
      </p>
    </Shell>
  );
}
