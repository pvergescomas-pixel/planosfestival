import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { CSP } from './src/csp';

/** Només en construir: en desenvolupament Vite necessita scripts en línia (HMR). */
const csp = (): Plugin => ({
  name: 'planol-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
});

// base './' perquè funcioni a GitHub Pages (https://usuari.github.io/repo/) sense configurar res més.
export default defineConfig({
  base: './',
  plugins: [preact(), csp()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
