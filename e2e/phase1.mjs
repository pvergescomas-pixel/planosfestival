// Prova extrem a extrem de la Fase 1 (Playwright global). Ús: npm run build && node e2e/phase1.mjs
// Les peticions a ICGC / Nominatim es resolen de debò amb curl, així es prova la URL real.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // Playwright global (NODE_PATH)
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);
const OUT = process.env.SHOTS ?? join(tmpdir(), 'planol-shots');
await run('mkdir', ['-p', OUT]);
const tmp = mkdtempSync(join(tmpdir(), 'e2e-'));
let seq = 0;
const cache = new Map();

async function viaCurl(url) {
  if (cache.has(url)) return cache.get(url);
  const f = join(tmp, `r${seq++}`);
  const { stdout } = await run('curl', ['-sS', '-m', '90', '-A', 'planol-festival-e2e/0.1', '-o', f, '-w', '%{http_code}|%{content_type}', url]);
  const [code, type] = stdout.split('|');
  const r = { status: Number(code), type, body: readFileSync(f) };
  cache.set(url, r);
  return r;
}

const fails = [];
const check = (ok, what, extra = '') => {
  console.log(`${ok ? '✓' : '✗'} ${what}${extra ? '  → ' + extra : ''}`);
  if (!ok) fails.push(what);
};

// servidor estàtic de la build
const srv = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch('http://localhost:4173/')).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
  geolocation: { latitude: 41.3881, longitude: 2.1865 },
  permissions: ['geolocation'],
  locale: 'ca-ES',
});
await context.route(/geoserveis\.icgc\.cat|nominatim\.openstreetmap\.org/, async (route) => {
  const r = await viaCurl(route.request().url());
  await route.fulfill({
    status: r.status,
    body: r.body,
    headers: { 'content-type': r.type, 'access-control-allow-origin': '*' },
  });
});
const page = await context.newPage();
const errors = [];
await page.addInitScript(() =>
  addEventListener('securitypolicyviolation', (e) => console.error(`CSP: ${e.violatedDirective} bloqueja ${e.blockedURI}`)),
);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

try {
  // ---------- inici ----------
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('[data-testid=new-plan]');
  check((await page.textContent('h1')) === 'Plànol Festival', 'Inici en català');
  await page.screenshot({ path: `${OUT}/1-home.png` });

  // ---------- captura: GPS ----------
  await page.click('[data-testid=new-plan]');
  await page.waitForSelector('.map.leaflet-container');
  await page.getByText('On sóc').click();
  await page.waitForFunction(() => Math.abs(window.__map.getCenter().lat - 41.3881) < 1e-3);
  check(true, 'Botó "On sóc" centra el mapa amb el GPS');

  // ---------- captura: cerca ----------
  await page.fill('input[type=search]', 'Parc de la Ciutadella Barcelona');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.hits button');
  const firstHit = await page.textContent('.hits button strong');
  check(/Ciutadella/i.test(firstHit), 'La cerca troba el parc', firstHit);
  await page.click('.hits button');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  const info = (await page.textContent('[data-testid=area-info]')).replace(/\s+/g, ' ');
  check(/\d.* × \d/.test(info), 'El marc mostra la mida en metres', info);
  const ctr = await page.evaluate(() => window.__map.getCenter());
  check(Math.abs(ctr.lat - 41.3884) < 0.003 && Math.abs(ctr.lng - 2.1863) < 0.003, 'El mapa encaixa el parc', JSON.stringify(ctr));
  check((await page.inputValue('input.name')) === 'Parc de la Ciutadella', 'El nom del plànol s\'omple sol');
  await page.screenshot({ path: `${OUT}/2-capture.png` });

  // capa mapa i tornar a ortofoto
  await page.getByText('Mapa', { exact: true }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/2b-capture-topo.png` });
  await page.getByText('Ortofoto', { exact: true }).click();
  await page.waitForLoadState('networkidle');

  // ---------- captura real ----------
  await page.getByText('Captura el plànol').click();
  await page.waitForURL(/#\/p\//, { timeout: 90000 });
  await page.waitForSelector('[data-testid=scalebar]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/3-editor.png` });
  check(true, 'Captura descarregada i obert l\'editor');

  // ---------- el que s'ha guardat ----------
  const saved = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('planol-festival');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const get = (store, key) =>
      new Promise((res) => {
        const q = key ? db.transaction(store).objectStore(store).get(key) : db.transaction(store).objectStore(store).getAll();
        q.onsuccess = () => res(q.result);
      });
    const [p] = await get('projects');
    const blob = await get('images', p.id);
    const bmp = await createImageBitmap(blob);
    return { p, imgW: bmp.width, imgH: bmp.height, type: blob.type, bytes: blob.size };
  });
  const b = saved.p.base;
  check(saved.imgW === b.w && saved.imgH === b.h, 'Imatge guardada té exactament w×h píxels', `${saved.imgW}×${saved.imgH}, ${(saved.bytes / 1024).toFixed(0)} KB ${saved.type}`);
  check(Math.abs(b.bbox.maxE - b.bbox.minE - b.w * b.pxSize) < 0.01 && Math.abs(b.bbox.maxN - b.bbox.minN - b.h * b.pxSize) < 0.01, 'bbox = píxels × metres/píxel', `${(b.w * b.pxSize).toFixed(1)} × ${(b.h * b.pxSize).toFixed(1)} m, ${b.pxSize} m/px`);
  check(b.crs === 'EPSG:25831' && b.bbox.minE > 400000 && b.bbox.minE < 460000, 'Georeferenciat en UTM 31N a la zona de Barcelona', JSON.stringify(b.bbox));

  // ---------- cinta mètrica amb ratolí ----------
  const rect = await page.locator('[data-testid=stage]').boundingBox();
  const W = b.w * b.pxSize;
  const H = b.h * b.pxSize;
  const at = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);
  await page.click('[data-testid=tool-measure]');
  const p1 = await at(W * 0.3, H * 0.5);
  const p2 = await at(W * 0.3 + 100, H * 0.5);
  await page.mouse.click(rect.x + p1.x, rect.y + p1.y);
  await page.mouse.click(rect.x + p2.x, rect.y + p2.y);
  let m = await page.evaluate(() => window.__planView.measurement);
  check(m !== null && Math.abs(m - 100) < 0.05, 'Mesurar 100 m exactes amb ratolí', String(m));

  // ---------- cinta mètrica amb dit ----------
  await page.click('[data-testid=tool-measure]'); // surt de mesurar (esborra)
  await page.click('[data-testid=tool-measure]'); // hi torna
  const q1 = await at(W * 0.5, H * 0.3);
  const q2 = await at(W * 0.5, H * 0.3 + 47.5);
  await page.touchscreen.tap(rect.x + q1.x, rect.y + q1.y);
  await page.touchscreen.tap(rect.x + q2.x, rect.y + q2.y);
  m = await page.evaluate(() => window.__planView.measurement);
  check(m !== null && Math.abs(m - 47.5) < 0.05, 'Mesurar 47,5 m amb un toc de dit', String(m));

  // arrossegar el punt B 40 px a la dreta
  const sc = await page.evaluate(() => window.__planView.scale);
  await page.mouse.move(rect.x + q2.x, rect.y + q2.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(rect.x + q2.x + i * 5, rect.y + q2.y, { steps: 2 });
  await page.mouse.up();
  m = await page.evaluate(() => window.__planView.measurement);
  const expected = Math.hypot(40 / sc, 47.5);
  check(m !== null && Math.abs(m - expected) < 0.6, 'Arrossegar un punt de la cinta ajusta la mesura', `${m?.toFixed(2)} m (esperat ${expected.toFixed(2)})`);

  // quadrícula
  await page.click('[data-testid=tool-grid]');
  await page.waitForTimeout(200);
  const sb = await page.getAttribute('[data-testid=scalebar]', 'data-meters');
  const sbpx = Number(await page.getAttribute('[data-testid=scalebar]', 'data-px-per-m'));
  check(Number(sb) * sbpx >= 79 && Number(sb) * sbpx < 400, 'Barra d\'escala amb llargada raonable', `${sb} m = ${(sb * sbpx).toFixed(0)} px`);
  await page.screenshot({ path: `${OUT}/4-grid-measure.png` });

  // ---------- pessic amb dos dits ----------
  await page.click('[data-testid=tool-measure]'); // surt de mesurar
  const cdp = await context.newCDPSession(page);
  const s0 = await page.evaluate(() => window.__planView.scale);
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 50, y: cy, id: 1 }, { x: cx + 50, y: cy, id: 2 }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 50 - i * 15, y: cy, id: 1 }, { x: cx + 50 + i * 15, y: cy, id: 2 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const s1 = await page.evaluate(() => window.__planView.scale);
  check(s1 / s0 > 2.5, 'Pessic amb dos dits amplia el plànol', `×${(s1 / s0).toFixed(1)}`);
  await page.screenshot({ path: `${OUT}/5-pinch.png` });

  // ---------- desplaçar el plànol ----------
  const o0 = await at(0, 0);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 12, cy + i * 6, { steps: 2 });
  await page.mouse.up();
  const o1 = await at(0, 0);
  check(Math.abs(o1.x - o0.x - 120) < 14 && Math.abs(o1.y - o0.y - 60) < 14, 'Arrossegar amb ratolí desplaça el plànol', `Δ(${(o1.x - o0.x).toFixed(0)}, ${(o1.y - o0.y).toFixed(0)}) esperat (120, 60)`);

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 7 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - i * 10, y: cy - i * 5, id: 7 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const o2 = await at(0, 0);
  check(Math.abs(o2.x - o1.x + 100) < 14 && Math.abs(o2.y - o1.y + 50) < 14, 'Arrossegar amb un dit desplaça el plànol', `Δ(${(o2.x - o1.x).toFixed(0)}, ${(o2.y - o1.y).toFixed(0)}) esperat (-100, -50)`);

  // després del pessic, tornar a "Ajusta" recupera la vista sencera
  await page.getByText('Ajusta').click();
  const fit = await page.evaluate(() => window.__planView.scale);
  check(fit > 0 && fit < s1, 'Ajusta torna a mostrar el plànol sencer', `${fit.toFixed(2)} px/m`);

  // ---------- persistència ----------
  await page.reload();
  await page.waitForSelector('[data-testid=scalebar]');
  check(true, 'Després de recarregar, el plànol continua a l\'editor (IndexedDB)');
  await page.getByText('Plànols').first().click();
  await page.waitForSelector('[data-testid=project-card]');
  check((await page.locator('[data-testid=project-card]').count()) === 1, 'El plànol apareix a la llista');
  await page.screenshot({ path: `${OUT}/6-home-with-project.png` });

  // castellà
  await page.getByRole('button', { name: 'ES', exact: true }).click();
  check((await page.textContent('h1')) === 'Plano Festival', 'Canvi a castellà');
  await page.getByRole('button', { name: 'CA', exact: true }).click();

  // ---------- sense connexió ----------
  await context.setOffline(true);
  await page.locator('[data-testid=project-card]').click();
  await page.waitForSelector('[data-testid=scalebar]');
  const offOk = await page.evaluate(() => window.__planView.scale > 0);
  check(offOk, 'El plànol capturat s\'obre sense connexió');
  await context.setOffline(false);
} catch (e) {
  console.log('✗ EXCEPCIÓ:', e.message.split('\n')[0]);
  fails.push('exception');
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
}

console.log(errors.length ? '\nErrors de consola:\n' + [...new Set(errors)].slice(0, 8).join('\n') : '\nCap error de consola');
if (errors.length) fails.push('errors de consola / CSP');
await browser.close();
srv.kill();
console.log(fails.length ? `\n${fails.length} comprovacions han fallat` : '\nTOT OK');
process.exit(fails.length ? 1 : 0);
