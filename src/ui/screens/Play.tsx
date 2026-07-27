import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { activeTimeline, prospectiveRecipient } from '../../game/engine';
import { correctSlots, modeRules, spanOf, spansOf } from '../../game/rules';
import type { Declaration } from '../../game/types';
import { useFaceDown } from '../../playback/useFaceDown';
import { usePlayback } from '../../playback/usePlayback';
import { useRevealedTrack, useStore } from '../../store';
import { PlayerList } from '../components/PlayerList';
import { ActionBar, PrimaryAction, Shell } from '../components/Shell';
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
  /** 答え合わせの申告。確定ボタンが操作バーにあるので、状態はここで持つ。 */
  const [decl, setDecl] = useState<Declaration>({ title: false, artist: false, year: false });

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
    setDecl({ title: false, artist: false, year: false });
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
        </div>
        <ActionBar>
          <PrimaryAction label="準備できた" onClick={() => setAckedTurn(turnKey)} />
        </ActionBar>
      </Shell>
    );
  }

  /**
   * 手番を進める操作。どの段階でも1つだけで、常に画面下部の同じ位置に出る。
   * ここに集めてあるのは、段階ごとにパネルが持っていると位置が揃わないため。
   */
  const action = (() => {
    switch (phase) {
      case 'idle':
        return { label: '▶ 曲を流す', onClick: startPlayback };
      case 'playing':
        // 再生中は「途中で止める」。弾かれて止まっているときは先へ進める逃げ道を出す。
        if (playback.status === 'playing' || playback.status === 'countdown') {
          return {
            label: '■ ここまでにする',
            onClick: playback.stopEarly,
            disabled: playback.status === 'countdown',
            tone: 'plain' as const,
          };
        }
        return { label: '配置に進む', onClick: () => dispatch({ type: 'FINISH_PLAYBACK' }) };
      case 'placing':
        return {
          label: plannedSlot == null ? '位置を選んでください' : 'ここに置く',
          disabled: plannedSlot == null,
          onClick: () => {
            if (plannedSlot != null) dispatch({ type: 'PLACE_CARD', slotIndex: plannedSlot });
          },
        };
      case 'steal_window':
        return { label: '答え合わせへ', onClick: () => dispatch({ type: 'CLOSE_STEAL_WINDOW' }) };
      case 'revealing':
        return {
          label: '結果を確定する',
          onClick: () => dispatch({ type: 'RESOLVE', declaration: decl }),
        };
      case 'resolved': {
        // 決着の判定は ResolvedPanel と同じにする（勝者が出た／トークンが尽きた）
        const over = game.winnerIds.length > 0 || game.log.at(-1)?.t === 'lose';
        return {
          label: over ? '結果を見る' : '次の手番へ',
          onClick: () => dispatch({ type: 'NEXT_TURN' }),
        };
      }
      default:
        return null;
    }
  })();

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
            decl={decl}
            onDeclare={setDecl}
          />
        );
      }

      case 'resolved':
        return (
          <ResolvedPanel game={game} track={revealedTrack} />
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
      {action && (
        // 答え合わせだけは、カードがめくれてから出す。位置は動かさず透明度だけで。
        <ActionBar className={phase === 'revealing' ? 'actionbar--delayed' : ''}>
          <PrimaryAction {...action} />
        </ActionBar>
      )}
    </Shell>
  );
}
