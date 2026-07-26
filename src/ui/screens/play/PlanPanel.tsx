import type { TrackIndex } from '../../../game/types';
import { Timeline } from '../../components/Timeline';

/**
 * 曲が流れている間に見せるタイムライン。
 *
 * 置く位置を考えたいのは曲を聴いている最中なので、配置画面を待たずにここで
 * 目星をつけられるようにする。選んだ位置は配置画面へそのまま引き継がれるので、
 * 曲が終わったら確定するだけでよい。並びは配置画面と同じにしてある。
 * 画面が切り替わったときに見た目が動くと、つけた目星を見失うため。
 */
export function PlanPanel({
  index,
  timeline,
  slot,
  onSelectSlot,
}: {
  index: TrackIndex;
  timeline: readonly string[];
  slot: number | null;
  onSelectSlot: (slotIndex: number) => void;
}) {
  return (
    <div className="panel panel--flat">
      <p className="muted">← 古い / 新しい →</p>
      <Timeline
        trackIds={timeline}
        index={index}
        selectable
        selectedSlot={slot}
        onSelectSlot={onSelectSlot}
      />
      <p className="muted center">
        {slot == null
          ? '聴きながら「＋」で置きたい位置に目星をつけられます。'
          : '目星をつけました。曲が終わったら、そのまま置けます。'}
      </p>
    </div>
  );
}
