import { useEffect, useState } from 'react';

import { STEAL_COST } from '../../../game/rules';
import type { GameState, TrackIndex } from '../../../game/types';
import { Timeline } from '../../components/Timeline';

const WINDOW_SEC = 15;

/**
 * 他プレイヤーが「HITSTER!」を宣言する画面。
 * 手番プレイヤーが置いた位置は伏せず表示する（実物のゲームでも見えている）。
 */
export function StealPanel({
  game,
  index,
  timeline,
  activeName,
  onDeclare,
  onWithdraw,
  onClose,
}: {
  game: GameState;
  index: TrackIndex;
  timeline: readonly string[];
  activeName: string;
  onDeclare: (playerId: string, slotIndex: number) => void;
  onWithdraw: (playerId: string) => void;
  onClose: () => void;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [left, setLeft] = useState(WINDOW_SEC);

  const { steals, placementIndex, activePlayerIndex } = game.turn;
  const declaredBy = new Set(steals.map((s) => s.playerId));

  // 誰かが位置を選んでいる間はタイマーを止める
  useEffect(() => {
    if (picking != null) return;
    if (left <= 0) {
      onClose();
      return;
    }
    const t = window.setTimeout(() => setLeft((v) => v - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left, picking, onClose]);

  const candidates = game.players.filter(
    (p, i) => i !== activePlayerIndex && p.tokens >= STEAL_COST,
  );

  const markers = [
    ...(placementIndex != null ? [{ slotIndex: placementIndex, label: activeName.slice(0, 3) }] : []),
    ...steals.map((s) => ({
      slotIndex: s.slotIndex,
      label: (game.players.find((p) => p.id === s.playerId)?.name ?? '?').slice(0, 3),
    })),
  ];

  if (picking != null) {
    const taken = new Set([placementIndex ?? -1, ...steals.map((s) => s.slotIndex)]);
    const name = game.players.find((p) => p.id === picking)?.name ?? '';
    return (
      <>
        <div className="panel stack center">
          <h2 style={{ margin: 0 }}>{name} の HITSTER!</h2>
          <p className="muted">
            正しいと思う位置にトークンを置いてください。すでに埋まっている位置は選べません。
          </p>
        </div>
        <div className="panel panel--flat">
          <Timeline
            trackIds={timeline}
            index={index}
            selectable
            selectedSlot={slot}
            stealMarkers={markers}
            onSelectSlot={(i) => {
              if (taken.has(i)) return;
              setSlot(i);
            }}
          />
        </div>
        <div className="btn-group">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPicking(null);
              setSlot(null);
            }}
          >
            やめる
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={slot == null || taken.has(slot)}
            onClick={() => {
              if (slot == null) return;
              onDeclare(picking, slot);
              setPicking(null);
              setSlot(null);
              setLeft(WINDOW_SEC);
            }}
          >
            ここに賭ける（🪙×{STEAL_COST}）
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="panel stack center">
        <h2 style={{ margin: 0 }}>HITSTER! できます</h2>
        <p className="muted">
          {activeName} の置いた位置が間違っていると思う人は、トークンを1枚賭けて正しい位置を指定できます。
          当たればカードを奪えます。
        </p>
        <div className="clock" aria-live="off">
          {left}
        </div>
      </div>

      <div className="panel panel--flat">
        <Timeline trackIds={timeline} index={index} stealMarkers={markers} />
      </div>

      <div className="stack">
        {candidates.length === 0 && (
          <p className="muted center">宣言できるプレイヤーがいません。</p>
        )}
        {candidates.map((p) => {
          const mine = steals.find((s) => s.playerId === p.id);
          return declaredBy.has(p.id) ? (
            <button
              key={p.id}
              type="button"
              className="btn btn--block btn--danger"
              onClick={() => onWithdraw(p.id)}
            >
              {p.name}: {slotName(mine?.slotIndex ?? 0, timeline.length)} に賭け中（取り消す）
            </button>
          ) : (
            <button
              key={p.id}
              type="button"
              className="btn btn--block"
              onClick={() => {
                setPicking(p.id);
                setSlot(null);
              }}
            >
              {p.name} が HITSTER!（🪙 {p.tokens}）
            </button>
          );
        })}
      </div>

      <button type="button" className="btn btn--primary btn--block btn--lg" onClick={onClose}>
        答え合わせへ
      </button>
    </>
  );
}

function slotName(i: number, len: number): string {
  if (i === 0) return '最古';
  if (i === len) return '最新';
  return `${i}–${i + 1}の間`;
}
