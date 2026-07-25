import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';

import { StoreProvider } from './store';
import { Home } from './ui/screens/Home';
import { Packs } from './ui/screens/Packs';
import { Play } from './ui/screens/Play';
import { Result } from './ui/screens/Result';
import { Rules } from './ui/screens/Rules';
import { Setup } from './ui/screens/Setup';

/**
 * GitHub Pages は SPA のフォールバックを持たないため HashRouter を使う。
 * 404.html でリダイレクトするハックを避けられる。
 */
export function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/play" element={<Play />} />
          <Route path="/result" element={<Result />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="/packs" element={<Packs />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </StoreProvider>
  );
}
