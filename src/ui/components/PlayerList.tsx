import { modeRules } from '../../game/rules';
import type { GameState } from '../../game/types';

/** 進行中の各プレイヤーの枚数とトークン。曲情報は含まない。 */
export function PlayerList({ game }: { game: GameState }) {
  const rules = modeRules(game.config.mode);
  if (rules.cooperative) {
    return (
      <div className="players">
        <div className="player-row player-row--active">
          <span className="player-row__name">チーム全員</span>
          <span className="badge">{game.sharedTimeline.length} 枚</span>
          {game.config.tokensEnabled && (
            <span className="badge badge--token">🪙 {game.sharedTokens}</span>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="players">
      {game.players.map((p, i) => (
        <div
          key={p.id}
          className={`player-row${i === game.turn.activePlayerIndex ? ' player-row--active' : ''}`}
        >
          <span className="player-row__name">{p.name}</span>
          <span className="badge">
            {p.timeline.length} / {game.config.targetCards} 枚
          </span>
          {game.config.tokensEnabled && <span className="badge badge--token">🪙 {p.tokens}</span>}
        </div>
      ))}
    </div>
  );
}
