import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { TEAM_ID } from '../../game/engine';
import { modeRules } from '../../game/rules';
import { Timeline } from '../components/Timeline';
import { TokenCoin } from '../components/Card';
import { Shell } from '../components/Shell';
import { useStore } from '../../store';

export function Result() {
  const navigate = useNavigate();
  const { game, index, ready, abandon } = useStore();

  useEffect(() => {
    if (ready && !game) navigate('/', { replace: true });
  }, [ready, game, navigate]);

  if (!game) return null;

  const rules = modeRules(game.config.mode);
  const won = game.winnerIds.length > 0;
  const lost = game.log.some((l) => l.t === 'lose');
  const winnerNames = game.winnerIds
    .map((id) => (id === TEAM_ID ? 'チーム' : game.players.find((p) => p.id === id)?.name))
    .filter(Boolean)
    .join('・');

  // このゲームで実際に出題された曲（獲得・捨て札を問わず）
  const playedIds = Array.from(
    new Set(
      game.log.flatMap((l) =>
        l.t === 'draw' || l.t === 'skip' || l.t === 'freeCard' ? [l.trackId] : [],
      ),
    ),
  );
  const played = playedIds
    .map((id) => index.get(id))
    .filter((t): t is NonNullable<typeof t> => t != null)
    .sort((a, b) => a.year - b.year);

  return (
    <Shell title="結果" back="/">
      {won ? (
        <div className="verdict verdict--good">{winnerNames} の勝ち！</div>
      ) : lost ? (
        <div className="verdict verdict--bad">トークンが尽きました。負けです。</div>
      ) : (
        <div className="verdict">ゲーム終了</div>
      )}

      {rules.cooperative ? (
        <section className="panel stack">
          <h2>チームのタイムライン（{game.sharedTimeline.length}枚）</h2>
          <Timeline trackIds={game.sharedTimeline} index={index} />
        </section>
      ) : (
        game.players.map((p) => (
          <section className="panel stack" key={p.id}>
            <h2 className="row">
              <span>
                {p.name} — {p.timeline.length}枚
              </span>
              {game.config.tokensEnabled && <TokenCoin count={p.tokens} />}
            </h2>
            <Timeline trackIds={p.timeline} index={index} />
          </section>
        ))
      )}

      <section className="panel stack">
        <h2>流れた曲（{played.length}曲）</h2>
        <ul className="tracklist">
          {played.map((t) => (
            <li key={t.id}>
              <span className="tracklist__year">{t.year}</span>
              <span style={{ flex: 1 }}>
                {t.title}
                <br />
                <span className="muted">{t.artist}</span>
              </span>
              {t.sources.appleMusic && (
                <a
                  href={`https://music.apple.com/jp/song/${t.sources.appleMusic.id}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Apple Music
                </a>
              )}
            </li>
          ))}
        </ul>
        <p className="muted">
          プレビュー音源は Apple の iTunes Search API 由来です。気に入った曲はストアで聴いてください。
        </p>
      </section>

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg"
        onClick={() => {
          abandon();
          navigate('/setup');
        }}
      >
        もう一度遊ぶ
      </button>
      <button
        type="button"
        className="btn btn--block"
        onClick={() => {
          abandon();
          navigate('/');
        }}
      >
        ホームへ
      </button>
    </Shell>
  );
}
