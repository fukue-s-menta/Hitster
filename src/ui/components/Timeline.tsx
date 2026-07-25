import { Fragment, type CSSProperties } from 'react';
import type { TrackIndex } from '../../game/types';
import { TrackCard, decadeHue } from './Card';

export interface StealMarker {
  slotIndex: number;
  label: string;
}

export interface TimelineProps {
  trackIds: readonly string[];
  index: TrackIndex;
  /** スロットをタップできるようにする */
  selectable?: boolean;
  selectedSlot?: number | null;
  onSelectSlot?: (slotIndex: number) => void;
  /** 答え合わせ後にスロットの正誤を色分けする */
  correctSlots?: readonly number[] | null;
  /** スティール宣言のマーカー */
  stealMarkers?: readonly StealMarker[];
  /** 新しく加わったカードを強調する */
  highlightTrackId?: string | null;
}

/**
 * タイムライン。ここに並ぶカードは既に公開済みなので年・曲名を出してよい。
 * 出題中のカードは絶対にここへ入れない（ネタバレ防止）。
 */
export function Timeline({
  trackIds,
  index,
  selectable = false,
  selectedSlot = null,
  onSelectSlot,
  correctSlots = null,
  stealMarkers = [],
  highlightTrackId = null,
}: TimelineProps) {
  const slotCount = trackIds.length + 1;

  const slot = (i: number) => {
    const markers = stealMarkers.filter((m) => m.slotIndex === i);
    const verdict = correctSlots == null ? null : correctSlots.includes(i) ? 'correct' : 'wrong';
    const cls = [
      'slot',
      verdict === 'correct' ? 'slot--correct' : '',
      verdict === 'wrong' && selectedSlot === i ? 'slot--wrong' : '',
    ]
      .filter(Boolean)
      .join(' ');

    let content = '';
    if (verdict === 'correct') content = '◯';
    else if (verdict === 'wrong' && selectedSlot === i) content = '✕';
    else if (selectable || selectedSlot === i) content = '＋';

    return (
      <button
        key={`slot-${i}`}
        type="button"
        className={cls}
        aria-pressed={selectedSlot === i}
        aria-label={slotLabel(i, slotCount)}
        disabled={!selectable}
        onClick={() => onSelectSlot?.(i)}
      >
        {markers.length > 0 ? (
          <span className="slot__steal">{markers.map((m) => m.label).join('/')}</span>
        ) : (
          content
        )}
      </button>
    );
  };

  return (
    <div className="timeline" role="group" aria-label="タイムライン">
      {slot(0)}
      {trackIds.map((id, i) => {
        const track = index.get(id);
        return (
          <Fragment key={id}>
            <div
              className="tl-item"
              style={
                track ? ({ '--card-hue': decadeHue(track.year) } as CSSProperties) : undefined
              }
            >
              <TrackCard track={track} highlight={highlightTrackId === id} />
              <span className="tl-item__tick" aria-hidden="true" />
            </div>
            {slot(i + 1)}
          </Fragment>
        );
      })}
    </div>
  );
}

function slotLabel(i: number, slotCount: number): string {
  if (i === 0) return 'いちばん古い位置に置く';
  if (i === slotCount - 1) return 'いちばん新しい位置に置く';
  return `${i}枚目と${i + 1}枚目の間に置く`;
}
