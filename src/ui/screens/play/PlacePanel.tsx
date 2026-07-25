import { useState } from 'react';

import type { GameState, TrackIndex } from '../../../game/types';
import { Timeline } from '../../components/Timeline';
import { CardBack } from '../../components/Card';

export function PlacePanel({
  game,
  index,
  timeline,
  activeName,
  onPlace,
}: {
  game: GameState;
  index: TrackIndex;
  timeline: readonly string[];
  activeName: string;
  onPlace: (slotIndex: number) => void;
}) {
  const [slot, setSlot] = useState<number | null>(null);

  return (
    <>
      <div className="panel stack center">
        <h2 style={{ margin: 0 }}>{activeName} の番</h2>
        <div className="place-card">
          {/* 伏せたまま置く。曲の情報はここにも載せない。 */}
          <CardBack label="この曲を置く" />
        </div>
        <p className="muted">今の曲は、いつの曲だと思いますか？ 置きたい位置の「＋」を選んでください。</p>
      </div>

      <div className="panel panel--flat">
        <p className="muted">← 古い / 新しい →</p>
        <Timeline
          trackIds={timeline}
          index={index}
          selectable
          selectedSlot={slot}
          onSelectSlot={setSlot}
        />
      </div>

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg"
        disabled={slot == null}
        onClick={() => slot != null && onPlace(slot)}
      >
        {slot == null ? '位置を選んでください' : 'ここに置く'}
      </button>

      {game.config.tokensEnabled && game.config.stealEnabled && (
        <p className="muted center">
          置いたあと、他のプレイヤーが「HITSTER!」を宣言できます。
        </p>
      )}
    </>
  );
}
