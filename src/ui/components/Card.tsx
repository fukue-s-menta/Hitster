import type { CSSProperties, ReactNode } from 'react';
import { releaseMonth } from '../../game/rules';
import type { Track } from '../../game/types';

/**
 * 年代ごとの色相。カードのアクセントに使い、ジャケット画像を持たない曲では
 * 背景そのものになる（168曲中15曲はアートワークが取れていない）。
 */
export function decadeHue(year: number): number {
  const decade = Math.floor(year / 10) * 10;
  const hues: Record<number, number> = {
    1950: 20,
    1960: 40,
    1970: 28,
    1980: 320,
    1990: 190,
    2000: 265,
    2010: 150,
    2020: 215,
  };
  return hues[decade] ?? 210;
}

function hueStyle(year: number): CSSProperties {
  return { '--card-hue': decadeHue(year) } as CSSProperties;
}

export type CardSize = 'sm' | 'lg';

/**
 * 表向きのカード。ジャケットを全面に敷き、下部にスクリムを重ねて年を載せる。
 * 年はゲームの中心情報なので、ジャケットより常に可読性を優先する。
 *
 * ここに来るのは既に公開済みのトラックだけ。出題中のカードを渡してはいけない。
 */
export function TrackCard({
  track,
  size = 'sm',
  highlight = false,
}: {
  track: Track | undefined;
  size?: CardSize;
  highlight?: boolean;
}) {
  if (!track) {
    return (
      <div className={`card card--${size} card--unknown`}>
        <span className="card__year">????</span>
      </div>
    );
  }

  const cls = ['card', `card--${size}`, highlight ? 'card--new' : '', track.artworkUrl ? '' : 'card--noart']
    .filter(Boolean)
    .join(' ');
  const month = releaseMonth(track);

  return (
    <div className={cls} style={hueStyle(track.year)}>
      {track.artworkUrl && (
        <div
          className="card__art"
          style={{ backgroundImage: `url("${track.artworkUrl}")` }}
          aria-hidden="true"
        />
      )}
      <div className="card__body">
        <span className="card__year">
          {track.year}
          {month != null && <span className="card__month">.{month}</span>}
        </span>
        <span className="card__title">{track.title}</span>
        <span className="card__artist">{track.artist}</span>
      </div>
    </div>
  );
}

/** 裏向きのカード。曲に関する情報は一切持たない。 */
export function CardBack({ size = 'sm', label }: { size?: CardSize; label?: ReactNode }) {
  return (
    <div className={`card card--${size} card--back`} aria-hidden={label ? undefined : true}>
      <svg className="card__mark" viewBox="0 0 64 64" role="presentation">
        <rect x="8" y="30" width="48" height="2.5" rx="1.25" fill="currentColor" opacity=".35" />
        <circle cx="16" cy="31" r="4.5" fill="currentColor" opacity=".55" />
        <circle cx="32" cy="31" r="4.5" fill="currentColor" opacity=".8" />
        <circle cx="48" cy="31" r="4.5" fill="currentColor" opacity=".35" />
      </svg>
      {label && <span className="card__backlabel">{label}</span>}
    </div>
  );
}

/**
 * めくり演出。`flipped` が false のあいだは裏面を見せる。
 * 表面には曲情報が載るので、答え合わせフェーズ以外で使わないこと。
 */
export function FlipCard({ track, flipped }: { track: Track; flipped: boolean }) {
  return (
    <div className={`flip${flipped ? ' flip--revealed' : ''}`}>
      <div className="flip__inner">
        <div className="flip__face flip__face--back">
          <CardBack size="lg" />
        </div>
        <div className="flip__face flip__face--front">
          <TrackCard track={track} size="lg" />
        </div>
      </div>
    </div>
  );
}

/** トークン。原作の物理トークンに相当するので、絵文字ではなくコインとして描く。 */
export function TokenCoin({ count, label }: { count: number; label?: string }) {
  return (
    <span className="coin" title={label ?? `トークン ${count} 枚`}>
      <span className="coin__disc" aria-hidden="true" />
      <span className="coin__count">{count}</span>
      <span className="visually-hidden">トークン {count} 枚</span>
    </span>
  );
}
