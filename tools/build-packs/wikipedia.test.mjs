import { describe, expect, it } from 'vitest';
import { looksLikeSong, parseReleaseDate } from './wikipedia.mjs';

describe('parseReleaseDate', () => {
  it('リンク付きの日本語表記', () => {
    expect(parseReleaseDate('| 発売日 = [[1983年]][[2月14日]]')).toEqual({ year: 1983, month: 2 });
  });
  it('プレーンな日本語表記', () => {
    expect(parseReleaseDate('|発売日 = 1999年11月17日')).toEqual({ year: 1999, month: 11 });
  });
  it('Start date テンプレート（値にパイプを含む）', () => {
    expect(parseReleaseDate('| Released = {{Start date|2020|10|14}}')).toEqual({
      year: 2020,
      month: 10,
    });
  });
  it('ISO 形式', () => {
    expect(parseReleaseDate('| リリース = 2023-04-12')).toEqual({ year: 2023, month: 4 });
  });
  it('年しか書かれていない場合', () => {
    expect(parseReleaseDate('| 発売日 = 1975年')).toEqual({ year: 1975, month: null });
  });
  it('後続フィールドの数字を拾わない', () => {
    expect(parseReleaseDate('| 発売日 = 1985年4月1日 | 規格 = 12cmCD | 前作 = 1999年')).toEqual({
      year: 1985,
      month: 4,
    });
  });
  it('発売日が無ければ null', () => {
    expect(parseReleaseDate('| 作詞 = 誰か\n本文')).toBeNull();
    expect(parseReleaseDate('')).toBeNull();
    expect(parseReleaseDate(null)).toBeNull();
  });
});

describe('looksLikeSong', () => {
  const seed = { title: 'め組のひと', artist: 'ラッツ&スター' };
  const body = "'''め組のひと'''は、[[ラッツ&スター]]のシングル。";

  it('記事名が一致し本文に歌手名があれば採用', () => {
    expect(looksLikeSong('め組のひと', body, seed)).toBe(true);
  });
  it('曖昧さ回避の括弧は無視する', () => {
    expect(looksLikeSong('め組のひと (曲)', body, seed)).toBe(true);
  });
  it('別の曲の記事は弾く', () => {
    expect(looksLikeSong('ランナウェイ', body, seed)).toBe(false);
  });
  it('歌手名が本文に無ければ弾く（同名異曲対策）', () => {
    expect(looksLikeSong('め組のひと', "'''め組のひと'''は、別の誰かのシングル。", seed)).toBe(false);
  });
});
