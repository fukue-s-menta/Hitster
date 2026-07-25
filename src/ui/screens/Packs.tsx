import { useEffect, useState } from 'react';

import { loadPackIndex, type PackSummary } from '../../packs/loader';
import { Notice, Shell } from '../components/Shell';

export function Packs() {
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPackIndex()
      .then(setPacks)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <Shell title="パック一覧" back="/">
      {error && <Notice kind="error">{error}</Notice>}
      {packs?.map((p) => (
        <section className="panel stack" key={p.id}>
          <h2 style={{ margin: 0 }}>{p.name}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {p.trackCount}曲 / {p.yearRange[0]}–{p.yearRange[1]} / 更新 {p.version}
          </p>
          <p className="muted" style={{ margin: 0 }}>
            音源:{' '}
            {p.providers.length > 0
              ? p.providers.join(', ')
              : 'なし（「手動再生」でのみ遊べます）'}
          </p>
        </section>
      ))}

      <Notice kind="info">
        パックはリポジトリの <code>seeds/*.csv</code> から <code>npm run build:packs</code> で生成します。
        年は MusicBrainz、30秒プレビューとアートワークは iTunes Search API から取得し、
        <code>seeds/overrides.json</code> で手動修正できます。
      </Notice>
    </Shell>
  );
}
