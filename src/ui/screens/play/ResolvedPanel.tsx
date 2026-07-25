import { TEAM_ID } from '../../../game/engine';
import type { GameState, Track } from '../../../game/types';
import { PlayerList } from '../../components/PlayerList';

export function ResolvedPanel({
  game,
  track,
  onNext,
}: {
  game: GameState;
  track: Track | null;
  onNext: () => void;
}) {
  const o = game.outcome;
  const nameOf = (id: string | null) =>
    id === TEAM_ID ? 'チーム' : (game.players.find((p) => p.id === id)?.name ?? null);

  const lost = game.log.at(-1)?.t === 'lose';
  const won = game.winnerIds.length > 0;

  const lines: string[] = [];
  if (o) {
    if (o.stolenBy) lines.push(`${nameOf(o.stolenBy)} がカードを奪いました。`);
    else if (o.awardedTo) lines.push(`${nameOf(o.awardedTo)} がカードを獲得しました。`);
    else if (o.failedClaim) lines.push('曲を言い当てられなかったので、カードは捨て札になりました。');
    else lines.push('カードは捨て札になりました。');

    if (o.tokensGained > 0) lines.push('トークンを1枚獲得しました。');
    if (o.tokensLost > 0) lines.push(`チームのトークンを${o.tokensLost}枚失いました。`);
    if (o.tokensForfeited > 0) lines.push(`賭けられたトークン${o.tokensForfeited}枚は没収されました。`);
  }

  return (
    <>
      <div className={`verdict verdict--${o?.placementCorrect ? 'good' : 'bad'}`}>
        {track ? `${track.year}年 — ${track.title}` : '結果'}
      </div>

      <div className="panel stack">
        {lines.map((l) => (
          <p key={l} style={{ margin: 0 }}>
            {l}
          </p>
        ))}
      </div>

      <PlayerList game={game} />

      {won && <div className="verdict verdict--good">{nameOf(game.winnerIds[0] ?? null)} の勝ち！</div>}
      {lost && <div className="verdict verdict--bad">トークンが尽きました。チームの負けです。</div>}

      <button type="button" className="btn btn--primary btn--block btn--lg" onClick={onNext}>
        {won || lost ? '結果を見る' : '次の手番へ'}
      </button>
    </>
  );
}
