import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages はサブパス (https://<user>.github.io/<repo>/) で配信されるため
// base をリポジトリ名に合わせる。ワークフローから BASE_PATH で上書きできる。
const base = process.env.BASE_PATH ?? '/Hitster/';

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tools/**/*.test.mjs'],
  },
});
