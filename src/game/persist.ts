import { SCHEMA_VERSION, type GameState } from './types';

const KEY = 'yearline.game';

export interface Saved {
  game: GameState;
  /** undo 用のスナップショット（新しいものが末尾） */
  history: GameState[];
}

export const HISTORY_LIMIT = 20;

export function saveGame(saved: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // 容量超過やプライベートブラウジングでは黙って諦める（ゲームは続行できる）
  }
}

export function loadGame(): Saved | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Saved;
    // スキーマが変わったセーブは復元しない（壊れた状態で遊ぶより作り直す方が安全）
    if (parsed?.game?.schemaVersion !== SCHEMA_VERSION) return null;
    if (!Array.isArray(parsed.game.players) || parsed.game.players.length === 0) return null;
    return { game: parsed.game, history: Array.isArray(parsed.history) ? parsed.history : [] };
  } catch {
    return null;
  }
}

export function clearGame(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
