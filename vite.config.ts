import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base './' perquè funcioni a GitHub Pages (https://usuari.github.io/repo/) sense configurar res més.
export default defineConfig({
  base: './',
  plugins: [preact()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
