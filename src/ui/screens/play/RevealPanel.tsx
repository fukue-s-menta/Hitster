import { useEffect, useState } from 'react';

import {
  formatRelease,
  modeRules,
  needsDeclaration,
  releaseMonth,
  secondClaim,
} from '../../../game/rules';
import { FlipCard } from '../../components/Card';
import { sfx } from '../../../playback/sfx';
import type { Declaration, GameState, Track, TrackIndex } from '../../../game/types';
import { Timeline } from '../../components/Timeline';
import { Notice } from '../../components/Shell';

/**
 * 答え合わせ画面。ここで初めて曲情報が DOM に載る。
 * track は store の useRevealedTrack 経由でしか渡ってこない。
 */
export function RevealPanel({
  game,
  index,
  timeline,
  track,
  correctSlots,
  placementCorrect,
  recipientName,
  onResolve,
}: {
  game: GameState;
  index: TrackIndex;
  timeline: readonly string[];
  track: Track;
  correctSlots: readonly number[];
  placementCorrect: boolean;
  recipientName: string | null;
  onResolve: (d: Declaration) => void;
}) {
  const { mode } = game.config;
  const rules = modeRules(mode);
  const [decl, setDecl] = useState<Declaration>({ title: false, artist: false, year: false });
  const ask = needsDeclaration(mode);
  // 2つめに何を訊くかは曲による。アニソンなら作品名の方が面白い。
  const second = secondClaim(track);

  // カードをめくってから結果を出す。ここがこのゲームでいちばん盛り上がる瞬間なので
  // 少しだけ間を作る。動きを減らす設定なら即座に開く。
  const [flipped, setFlipped] = useState(false);
  useEffect(() => {
    setFlipped(false);
    const flip = window.setTimeout(() => {
      setFlipped(true);
      sfx.flip();
    }, 250);
    // めくり終わりに合わせて正誤を鳴らす
    const verdict = window.setTimeout(() => {
      if (placementCorrect) sfx.correct();
      else sfx.wrong();
    }, 900);
    return () => {
      window.clearTimeout(flip);
      window.clearTimeout(verdict);
    };
  }, [track.id, placementCorrect]);

  const toggle = (k: keyof Declaration) => setDecl((d) => ({ ...d, [k]: !d[k] }));

  return (
    <div className="stack">
      <FlipCard track={track} flipped={flipped} />

      {/* 何の作品の曲だったかは、申告を出さないモードでも知りたい情報なので常に出す */}
      {second.key === 'work' && <p className="center after-flip">『{second.value}』</p>}

      <div className={`verdict verdict--${placementCorrect ? 'good' : 'bad'} after-flip`}>
        {placementCorrect ? '正解！' : 'はずれ'}
      </div>

      {track.yearConfidence !== 'high' && (
        <p className="muted center after-flip">
          ※ この曲の年は{track.yearSource}の1ソースだけで、原曲の初出年とずれている可能性があります。
        </p>
      )}

      <div className="panel panel--flat after-flip">
        <p className="muted">◯ が正しい位置。同じ年の曲があるときは複数の位置が正解になります。</p>
        <Timeline
          trackIds={timeline}
          index={index}
          selectedSlot={game.turn.placementIndex}
          correctSlots={correctSlots}
          stealMarkers={game.turn.steals.map((s) => ({
            slotIndex: s.slotIndex,
            label: (game.players.find((p) => p.id === s.playerId)?.name ?? '?').slice(0, 3),
          }))}
        />
      </div>

      {ask && (
        <div className="panel stack after-flip">
          <h3>
            {rules.requiresTitleArtist
              ? `${recipientName ?? 'カードを取る人'} は言えましたか？`
              : `${game.players[game.turn.activePlayerIndex]?.name} は言えましたか？`}
          </h3>
          {rules.requiresTitleArtist ? (
            <Notice kind="info">
              このモードでは、
              {rules.requiresYear
                ? `曲名・${second.label}・発売年`
                : `曲名と${second.label}`}
              を全て言えないとカードを獲得できません。
            </Notice>
          ) : (
            <Notice kind="info">
              曲名と{second.label}を両方言えていれば、置いた位置が外れていてもトークンを1枚もらえます。
            </Notice>
          )}
          <button
            type="button"
            className="choice__item"
            aria-pressed={decl.title}
            onClick={() => toggle('title')}
          >
            <span className="choice__label">曲名を言えた</span>
            <span className="choice__desc">{track.title}</span>
          </button>
          <button
            type="button"
            className="choice__item"
            aria-pressed={decl.artist}
            onClick={() => toggle('artist')}
          >
            <span className="choice__label">{second.label}を言えた</span>
            <span className="choice__desc">{second.value}</span>
          </button>
          {rules.requiresYear && (
            <button
              type="button"
              className="choice__item"
              aria-pressed={decl.year}
              onClick={() => toggle('year')}
            >
              <span className="choice__label">
                {releaseMonth(track) == null ? '発売年も言えた' : '発売年月も言えた'}
              </span>
              <span className="choice__desc">{formatRelease(track)}</span>
            </button>
          )}
          <p className="muted">
            表記ゆれの自動判定はしません。テーブルのみんなで「言えた / 言えなかった」を決めてください。
          </p>
        </div>
      )}

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg after-flip"
        onClick={() => onResolve(decl)}
      >
        結果を確定する
      </button>
    </div>
  );
}
