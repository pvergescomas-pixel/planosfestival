// Utilitats comunes de les proves extrem a extrem (Playwright global).
// Les peticions a ICGC / Nominatim es resolen de debò amb curl, així es prova la URL real.
import { createRequire } from 'node:module';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const run = promisify(execFile);

export const SHOTS = process.env.SHOTS ?? join(tmpdir(), 'planol-shots');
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

export async function start() {
  await run('mkdir', ['-p', SHOTS]);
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
    await route.fulfill({ status: r.status, body: r.body, headers: { 'content-type': r.type, 'access-control-allow-origin': '*' } });
  });
  const page = await context.newPage();
  // Qualsevol violació de la Content-Security-Policy ha de fer fallar la prova.
  await page.addInitScript(() =>
    addEventListener('securitypolicyviolation', (e) => console.error(`CSP: ${e.violatedDirective} bloqueja ${e.blockedURI}`)),
  );
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

  const fails = [];
  const check = (ok, what, extra = '') => {
    console.log(`${ok ? '✓' : '✗'} ${what}${extra !== '' ? '  → ' + extra : ''}`);
    if (!ok) fails.push(what);
    return ok;
  };
  const finish = async () => {
    console.log(errors.length ? '\nErrors de consola:\n' + [...new Set(errors)].slice(0, 8).join('\n') : '\nCap error de consola');
    if (errors.length) fails.push('errors de consola / CSP');
    await browser.close();
    srv.kill();
    console.log(fails.length ? `\n${fails.length} comprovacions han fallat` : '\nTOT OK');
    process.exit(fails.length ? 1 : 0);
  };
  return { browser, context, page, check, finish, errors, fails };
}

/** Home → nou plànol → cerca → captura real. Acaba a l'editor. */
export async function captureCiutadella(page, { zoom = 18.2 } = {}) {
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('[data-testid=new-plan]');
  await page.click('[data-testid=new-plan]');
  await page.waitForSelector('.map.leaflet-container');
  await page.fill('input[type=search]', 'Parc de la Ciutadella Barcelona');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.hits button');
  await page.click('.hits button');
  await page.evaluate((z) => window.__map.setZoom(z, { animate: false }), zoom);
  await page.waitForLoadState('networkidle');
  await page.getByText('Captura el plànol').click();
  await page.waitForURL(/#\/p\//, { timeout: 90000 });
  await page.waitForSelector('[data-testid=scalebar]');
  await page.waitForFunction(() => !!window.__planView);
}
