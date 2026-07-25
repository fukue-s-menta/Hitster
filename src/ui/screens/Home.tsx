import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { loadPackIndex, type PackSummary } from '../../packs/loader';
import { useStore } from '../../store';
import { Notice, Shell } from '../components/Shell';

export function Home() {
  const navigate = useNavigate();
  const { game, ready, abandon, error, clearError } = useStore();
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  useEffect(() => {
    loadPackIndex()
      .then(setPacks)
      .catch((e: unknown) => setPackError(e instanceof Error ? e.message : String(e)));
  }, []);

  const inProgress = game != null && game.turn.phase !== 'finished';

  return (
    <Shell title="音年表 / Year Line">
      <p className="muted">
        曲を聴いて、発売年の正しい位置に置いていくパーティゲーム。先に
        {game?.config.targetCards ?? 10}枚そろえた人の勝ち。
      </p>

      {error && (
        <Notice kind="error">
          {error}{' '}
          <button type="button" className="btn btn--ghost" onClick={clearError}>
            閉じる
          </button>
        </Notice>
      )}

      {ready && inProgress && (
        <div className="panel stack">
          <h2>続きから</h2>
          <p className="muted">
            {game.players.map((p) => p.name).join('・')} / {modeLabel(game.config.mode)} /{' '}
            {game.log.filter((l) => l.t === 'resolve').length} 手番終了
          </p>
          <button
            type="button"
            className="btn btn--primary btn--block btn--lg"
            onClick={() => navigate('/play')}
          >
            再開する
          </button>
          <button
            type="button"
            className="btn btn--danger btn--block"
            onClick={() => {
              if (confirm('進行中のゲームを破棄しますか？')) abandon();
            }}
          >
            破棄する
          </button>
        </div>
      )}

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg"
        onClick={() => navigate('/setup')}
      >
        新しいゲームを始める
      </button>

      <div className="btn-group">
        <Link className="btn" to="/rules">
          遊び方
        </Link>
        <Link className="btn" to="/packs">
          パック一覧
        </Link>
      </div>

      {packError && <Notice kind="error">パックを読み込めませんでした: {packError}</Notice>}
      {packs && packs.length === 0 && (
        <Notice kind="warn">
          パックが1つもありません。<code>npm run build:packs</code> を実行してください。
        </Notice>
      )}

      <p className="muted center">
        非公式のファンメイド実装です。ボードゲーム「Hitster」（Jumbo 社）とは関係ありません。
      </p>
    </Shell>
  );
}

export function modeLabel(mode: string): string {
  return (
    { original: 'オリジナル', pro: 'プロ', expert: 'エキスパート', coop: '協力' }[mode] ?? mode
  );
}
