import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { createGame, reduce, type Action } from './game/engine';
import { HISTORY_LIMIT, clearGame, loadGame, saveGame } from './game/persist';
import type { GameConfig, GameState, Track, TrackIndex } from './game/types';
import { applyPackTheme, buildIndex, loadPacks, playableTrackIds } from './packs/loader';

interface StoreValue {
  game: GameState | null;
  index: TrackIndex;
  /** localStorage の復元が終わったか */
  ready: boolean;
  busy: boolean;
  error: string | null;
  canUndo: boolean;
  dispatch: (action: Action) => void;
  undo: () => void;
  startGame: (config: GameConfig, playerNames: string[]) => Promise<void>;
  abandon: () => void;
  clearError: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

const EMPTY_INDEX: TrackIndex = new Map();

export function StoreProvider({ children }: { children: ReactNode }) {
  const [game, setGame] = useState<GameState | null>(null);
  const [index, setIndex] = useState<TrackIndex>(EMPTY_INDEX);
  const [history, setHistory] = useState<GameState[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const indexRef = useRef<TrackIndex>(EMPTY_INDEX);
  indexRef.current = index;

  // 起動時に保存されたゲームを復元する
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = loadGame();
      if (!saved) {
        setReady(true);
        return;
      }
      try {
        const packs = await loadPacks(saved.game.config.packIds);
        if (cancelled) return;
        const idx = buildIndex(packs);
        // パックが差し替わって曲が消えていると復元しても遊べない
        const known = saved.game.deck.every((id) => idx.has(id));
        if (!known) {
          clearGame();
          setError('保存されたゲームのパックが更新されています。新しく始めてください。');
        } else {
          applyPackTheme(packs);
          setIndex(idx);
          setGame(saved.game);
          setHistory(saved.history);
        }
      } catch {
        clearGame();
        setError('保存されたゲームを復元できませんでした。');
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 変化のたびに保存する
  useEffect(() => {
    if (game) saveGame({ game, history });
  }, [game, history]);

  const dispatch = useCallback((action: Action) => {
    setGame((prev) => {
      if (!prev) return prev;
      const next = reduce(prev, action, indexRef.current);
      if (next === prev) return prev;
      setHistory((h) => [...h, prev].slice(-HISTORY_LIMIT));
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1] as GameState;
      setGame(last);
      return h.slice(0, -1);
    });
  }, []);

  const startGame = useCallback(async (config: GameConfig, playerNames: string[]) => {
    setBusy(true);
    setError(null);
    try {
      const packs = await loadPacks(config.packIds);
      const idx = buildIndex(packs);
      const ids = playableTrackIds(idx, config.provider);
      const next = createGame({ config, playerNames, trackIds: ids, index: idx });
      applyPackTheme(packs);
      setIndex(idx);
      setHistory([]);
      setGame(next);
      saveGame({ game: next, history: [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }, []);

  const abandon = useCallback(() => {
    applyPackTheme([]);
    clearGame();
    setGame(null);
    setHistory([]);
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      game,
      index,
      ready,
      busy,
      error,
      canUndo: history.length > 0,
      dispatch,
      undo,
      startGame,
      abandon,
      clearError: () => setError(null),
    }),
    [game, index, ready, busy, error, history.length, dispatch, undo, startGame, abandon],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('StoreProvider の外で useStore が呼ばれました');
  return v;
}

/** ゲーム進行中であることが前提の画面で使う。 */
export function useGame(): { game: GameState; index: TrackIndex } {
  const { game, index } = useStore();
  if (!game) throw new Error('ゲームが開始されていません');
  return { game, index };
}

/**
 * ネタバレ防止の要。答え合わせ以降のフェーズでしか Track を返さない。
 * 画面側がうっかり曲情報を描画してしまう事故を、この一箇所で止める。
 */
export function useRevealedTrack(): Track | null {
  const { game, index } = useStore();
  if (!game) return null;
  const { phase, currentTrackId } = game.turn;
  if (phase !== 'revealing' && phase !== 'resolved') return null;
  if (!currentTrackId) return null;
  return index.get(currentTrackId) ?? null;
}
