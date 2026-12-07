// Genera el service worker a partir de sw.template.js (vegeu vite.config.ts). Funció pura, amb proves.

/** Posa la versió i la llista d'arxius al servei. Les rutes són relatives a sw.js. */
export function renderSw(template: string, files: string[], build: string): string {
  if (!/^[0-9a-f]{8,64}$/.test(build)) throw new Error('identificador de versió no vàlid');
  const list = [...new Set(files)].sort().map((f) => (f.startsWith('./') ? f : `./${f}`));
  if (!list.includes('./index.html')) throw new Error('index.html no és a la llista d\'arxius del service worker');
  const out = template.replace('__BUILD__', build).replace('__FILES__', JSON.stringify(list));
  if (out.includes('__BUILD__') || out.includes('__FILES__')) throw new Error('queden marcadors sense substituir');
  return out;
}
