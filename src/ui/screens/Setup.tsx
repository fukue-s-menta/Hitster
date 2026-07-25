import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';

import { randomSeed } from '../../game/deck';
import { DEFAULT_TARGET_CARDS, modeRules } from '../../game/rules';
import type { GameConfig, GameMode, ProviderId, StartMode } from '../../game/types';
import { loadPackIndex, type PackSummary } from '../../packs/loader';
import { PROVIDERS } from '../../playback/providers';
import { isSfxEnabled, setSfxEnabled, sfx } from '../../playback/sfx';
import { useStore } from '../../store';
import { Notice, Shell } from '../components/Shell';

const MODES: { id: GameMode; label: string; desc: string }[] = [
  { id: 'original', label: 'オリジナル', desc: 'トークン2枚。曲名とアーティスト名を当てるとトークンが増える。' },
  { id: 'pro', label: 'プロ', desc: 'トークン5枚。カード獲得に曲名＋アーティスト名の正答が必要。' },
  { id: 'expert', label: 'エキスパート', desc: 'トークン3枚。曲名＋アーティスト名＋発売年まで必要。' },
  { id: 'coop', label: '協力', desc: '全員で1チーム。誤配置でトークンが減り、尽きたら負け。' },
];

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;

export function Setup() {
  const navigate = useNavigate();
  const { startGame, busy, error, clearError } = useStore();

  const [mode, setMode] = useState<GameMode>('original');
  const [names, setNames] = useState<string[]>(['プレイヤー1', 'プレイヤー2']);
  const [provider, setProvider] = useState<ProviderId>('preview');
  const [packIds, setPackIds] = useState<string[]>([]);
  const [targetCards, setTargetCards] = useState(DEFAULT_TARGET_CARDS);
  const [clipSec, setClipSec] = useState(30);
  const [startMode, setStartMode] = useState<StartMode>('countdown');
  const [revealDelaySec, setRevealDelaySec] = useState(3);
  const [tokensEnabled, setTokensEnabled] = useState(true);
  const [stealEnabled, setStealEnabled] = useState(true);
  // 効果音はゲームのルールではなく端末の好みなので、config ではなく localStorage に持つ
  const [sfxOn, setSfxOn] = useState(isSfxEnabled);

  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  useEffect(() => {
    loadPackIndex()
      .then((list) => {
        setPacks(list);
        setPackIds(list.map((p) => p.id));
        // プレビュー音源を持つパックが1つも無ければ手動再生を既定にする
        if (!list.some((p) => p.providers.includes('preview'))) setProvider('manual');
      })
      .catch((e: unknown) => setPackError(e instanceof Error ? e.message : String(e)));
  }, []);

  const selected = useMemo(
    () => (packs ?? []).filter((p) => packIds.includes(p.id)),
    [packs, packIds],
  );

  /** 選んだプロバイダで実際に使える曲数の目安。 */
  const usableCount = useMemo(() => {
    if (provider === 'manual') return selected.reduce((n, p) => n + p.trackCount, 0);
    return selected
      .filter((p) => p.providers.includes(provider))
      .reduce((n, p) => n + p.trackCount, 0);
  }, [selected, provider]);

  const trimmedNames = names.map((n, i) => n.trim() || `プレイヤー${i + 1}`);
  const needed = trimmedNames.length + 1;
  const enoughTracks = usableCount >= needed;
  const comfortable = usableCount >= trimmedNames.length * targetCards * 1.5;

  const canStart = packIds.length > 0 && enoughTracks && !busy;

  const submit = async () => {
    const config: GameConfig = {
      mode,
      targetCards,
      provider,
      packIds,
      clipSec,
      revealDelaySec,
      startMode,
      tokensEnabled,
      stealEnabled: stealEnabled && tokensEnabled && !modeRules(mode).cooperative,
      seed: randomSeed(),
    };
    try {
      await startGame(config, trimmedNames);
      navigate('/play');
    } catch {
      // エラーは store 側で表示する
    }
  };

  return (
    <Shell title="ゲームの設定" back="/">
      {error && (
        <Notice kind="error">
          {error}{' '}
          <button type="button" className="btn btn--ghost" onClick={clearError}>
            閉じる
          </button>
        </Notice>
      )}

      <section className="panel stack">
        <h2>モード</h2>
        <div className="choice">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="choice__item"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
            >
              <span className="choice__label">{m.label}</span>
              <span className="choice__desc">{m.desc}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel stack">
        <h2>プレイヤー（{names.length}人）</h2>
        {names.map((n, i) => (
          <div className="row" key={i}>
            <input
              type="text"
              value={n}
              maxLength={16}
              aria-label={`プレイヤー${i + 1}の名前`}
              onChange={(e) =>
                setNames((prev) => prev.map((v, k) => (k === i ? e.target.value : v)))
              }
            />
            <button
              type="button"
              className="btn btn--ghost"
              aria-label={`プレイヤー${i + 1}を削除`}
              disabled={names.length <= MIN_PLAYERS}
              onClick={() => setNames((prev) => prev.filter((_, k) => k !== i))}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn--block"
          disabled={names.length >= MAX_PLAYERS}
          onClick={() => setNames((prev) => [...prev, `プレイヤー${prev.length + 1}`])}
        >
          ＋ プレイヤーを追加
        </button>
      </section>

      <section className="panel stack">
        <h2>音源</h2>
        <div className="choice">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="choice__item"
              aria-pressed={provider === p.id}
              disabled={!p.available}
              onClick={() => setProvider(p.id)}
            >
              <span className="choice__label">{p.label}</span>
              <span className="choice__desc">
                {p.available ? p.description : `使用不可: ${p.unavailableReason}`}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel stack">
        <h2>パック</h2>
        {packError && <Notice kind="error">{packError}</Notice>}
        {packs?.map((p) => (
          <button
            key={p.id}
            type="button"
            className="choice__item"
            aria-pressed={packIds.includes(p.id)}
            onClick={() =>
              setPackIds((prev) =>
                prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
              )
            }
          >
            <span className="choice__label">
              <span
                className="pack-swatch"
                style={{ '--swatch-hue': p.theme?.hue ?? 40 } as CSSProperties}
              />
              {p.name}
            </span>
            <span className="choice__desc">
              {p.trackCount}曲 / {p.yearRange[0]}–{p.yearRange[1]} /{' '}
              {p.providers.length > 0 ? `音源: ${p.providers.join(', ')}` : '音源URLなし（手動再生向け）'}
            </span>
          </button>
        ))}
        <p className="muted">選択中のパックで使える曲: {usableCount} 曲</p>
        {!enoughTracks && packIds.length > 0 && (
          <Notice kind="error">
            この組み合わせでは曲が足りません（最低 {needed} 曲必要）。パックか音源の選択を見直してください。
          </Notice>
        )}
        {enoughTracks && !comfortable && (
          <Notice kind="warn">
            曲数が少なめです。{trimmedNames.length}人で{targetCards}枚まで遊ぶには
            {Math.ceil(trimmedNames.length * targetCards * 1.5)}曲以上あると快適です。
          </Notice>
        )}
      </section>

      <section className="panel stack">
        <h2>詳細</h2>

        <div className="field">
          <label htmlFor="target">目標枚数: {targetCards} 枚</label>
          <input
            id="target"
            type="range"
            min={5}
            max={15}
            value={targetCards}
            onChange={(e) => setTargetCards(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="clip">1曲の再生時間: {clipSec} 秒</label>
          <input
            id="clip"
            type="range"
            min={10}
            max={60}
            step={5}
            value={clipSec}
            onChange={(e) => setClipSec(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label>再生の始め方</label>
          <div className="choice">
            <button
              type="button"
              className="choice__item"
              aria-pressed={startMode === 'countdown'}
              onClick={() => setStartMode('countdown')}
            >
              <span className="choice__label">カウントダウン</span>
              <span className="choice__desc">数秒後に再生。その間に端末を伏せる。</span>
            </button>
            <button
              type="button"
              className="choice__item"
              aria-pressed={startMode === 'facedown'}
              onClick={() => setStartMode('facedown')}
            >
              <span className="choice__label">伏せたら再生</span>
              <span className="choice__desc">端末を裏返すと再生開始（対応端末のみ）。</span>
            </button>
          </div>
        </div>

        {startMode === 'countdown' && (
          <div className="field">
            <label htmlFor="delay">カウントダウン: {revealDelaySec} 秒</label>
            <input
              id="delay"
              type="range"
              min={0}
              max={10}
              value={revealDelaySec}
              onChange={(e) => setRevealDelaySec(Number(e.target.value))}
            />
          </div>
        )}

        <button
          type="button"
          className="choice__item"
          aria-pressed={sfxOn}
          onClick={() => {
            const next = !sfxOn;
            setSfxOn(next);
            setSfxEnabled(next);
            if (next) sfx.correct();
          }}
        >
          <span className="choice__label">効果音: {sfxOn ? 'あり' : 'なし'}</span>
          <span className="choice__desc">
            正解・不正解・カウントダウンで音が鳴ります。曲の再生とは別の音量です。
          </span>
        </button>

        <button
          type="button"
          className="choice__item"
          aria-pressed={tokensEnabled}
          onClick={() => setTokensEnabled((v) => !v)}
        >
          <span className="choice__label">トークンを使う: {tokensEnabled ? 'はい' : 'いいえ'}</span>
          <span className="choice__desc">
            スキップ・スティール・無条件獲得が使えます。オフにすると配置だけの簡易版になります。
          </span>
        </button>

        <button
          type="button"
          className="choice__item"
          aria-pressed={stealEnabled && tokensEnabled}
          disabled={!tokensEnabled || modeRules(mode).cooperative}
          onClick={() => setStealEnabled((v) => !v)}
        >
          <span className="choice__label">
            スティール（HITSTER!宣言）: {stealEnabled && tokensEnabled ? 'あり' : 'なし'}
          </span>
          <span className="choice__desc">
            {modeRules(mode).cooperative
              ? '協力モードでは使いません。'
              : '他人の手番でトークンを賭けてカードを奪えます。'}
          </span>
        </button>
      </section>

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg"
        disabled={!canStart}
        onClick={submit}
      >
        {busy ? '準備中…' : 'ゲーム開始'}
      </button>
    </Shell>
  );
}
