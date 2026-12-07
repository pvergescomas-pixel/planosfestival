// La app ha d'obrir-se i funcionar sense connexió (al parc, sense Wi-Fi). Ús: npm run build && node e2e/offline.mjs
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const { context, page, check, finish, fails } = await start();
const els = () => page.evaluate(() => window.__planView.getElements());

try {
  await context.setGeolocation({ latitude: 41.3881, longitude: 2.1865, accuracy: 5 });
  await captureCiutadella(page);
  // un element, perquè es vegi que les dades del plànol també hi són
  await page.evaluate(() => {
    const v = window.__planView;
    const c = v.centerWorld();
    v.addElements([{ id: 'carpa-offline', item: 'carpa', kind: 'rect', x: c.x, y: c.y, w: 3, h: 3, rot: 0, label: 'Carpa' }]);
  });
  await page.waitForTimeout(500);

  // ---------- el service worker s'instal·la i controla la pàgina ----------
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 });
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(k + ' ' + new URL(r.url).pathname);
    return out;
  });
  check(cached.some((c) => c.endsWith('/index.html')), 'El service worker ha desat index.html', cached.length + ' arxius');
  check(cached.some((c) => /assets\/.+\.js$/.test(c)) && cached.some((c) => /assets\/.+\.css$/.test(c)), 'I el JavaScript i el CSS de l\'app');
  check(cached.some((c) => c.endsWith('/manifest.webmanifest')) && cached.some((c) => c.endsWith('/icon-192.png')), 'I el manifest i les icones');
  const hosts = await page.evaluate(async () => {
    const h = new Set();
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) h.add(new URL(r.url).host);
    return [...h];
  });
  check(hosts.length === 1 && hosts[0] === 'localhost:4173', 'Només hi ha arxius de l\'app: res d\'ICGC ni Nominatim a la memòria cau', hosts.join(', '));

  // ---------- manifest vàlid ----------
  const man = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  check(man.display === 'standalone' && man.start_url === './' && man.scope === './', 'El manifest permet instal·lar-la a la pantalla d\'inici', `${man.name} · ${man.display}`);
  check(man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable') && man.icons.some((i) => i.sizes === '192x192'), 'Amb icones de 192 i 512 px (també «maskable»)');

  // ---------- sense xarxa ----------
  await context.setOffline(true);
  await page.goto('about:blank');
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('[data-testid=new-plan]', { timeout: 10000 });
  check(true, 'Sense connexió, l\'app s\'obre');
  await page.screenshot({ path: `${SHOTS}/p3-offline-home.png` });
  const card = page.locator('text=Parc de la Ciutadella').first();
  check(await card.isVisible(), 'I el plànol guardat surt a la llista');
  await card.click();
  await page.waitForFunction(() => !!window.__planView, null, { timeout: 10000 });
  await page.waitForSelector('[data-testid=scalebar]');
  check((await els()).some((e) => e.id === 'carpa-offline'), 'El plànol s\'obre amb la imatge i els elements guardats', `${(await els()).length} element`);

  // el GPS funciona sense xarxa: és el receptor, no internet
  await page.click('[data-testid=tool-locate]');
  await page.waitForSelector('[data-testid=gpschip][data-state=on]', { timeout: 8000 });
  check(true, 'La posició GPS funciona sense connexió');
  await page.click('[data-testid=fab-here]');
  await page.fill('[data-testid=add-input]', 'barra');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ctxbar]');
  check((await els()).length === 2, 'Es poden afegir elements sense connexió');
  await page.screenshot({ path: `${SHOTS}/p3-offline-editor.png` });
  await page.click('[data-testid=gps-stop]');
  await context.setOffline(false);
} catch (e) {
  console.log('✗ EXCEPCIÓ:', e.message.split('\n')[0]);
  fails.push('exception');
  await page.screenshot({ path: `${SHOTS}/offline-error.png` }).catch(() => {});
}
await finish();
