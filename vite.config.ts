import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { CSP } from './src/csp';
import { renderSw } from './src/swBuild';

/** Només en construir: en desenvolupament Vite necessita scripts en línia (HMR). */
const csp = (): Plugin => ({
  name: 'planol-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
});

/**
 * Genera dist/sw.js perquè l'app s'obri sense connexió. La versió és un hash del contingut de tot el que s'hi desa:
 * si canvia qualsevol cosa, el navegador veu un sw.js diferent i s'actualitza (no es queda amb una versió vella).
 */
const offline = (): Plugin => ({
  name: 'planol-offline',
  apply: 'build',
  enforce: 'post',
  generateBundle(_opts, bundle) {
    const hash = createHash('sha256');
    const files: string[] = [];
    for (const name of Object.keys(bundle).sort()) {
      const out = bundle[name];
      files.push(name);
      hash.update(name).update(out.type === 'chunk' ? out.code : out.source);
    }
    for (const name of readdirSync('public').sort()) {
      files.push(name);
      hash.update(name).update(readFileSync(`public/${name}`));
    }
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: renderSw(readFileSync('sw.template.js', 'utf8'), files, hash.digest('hex').slice(0, 16)),
    });
  },
});

// base './' perquè funcioni a GitHub Pages (https://usuari.github.io/repo/) sense configurar res més.
export default defineConfig({
  base: './',
  plugins: [preact(), csp(), offline()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
