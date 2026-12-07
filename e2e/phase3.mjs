// Prova extrem a extrem de la Fase 3 (treball de camp: posició GPS en viu). Ús: npm run build && node e2e/phase3.mjs
// Es mou el "usuari" amb la geolocalització simulada de Playwright i es comprova on surt al plànol.
import { createRequire } from 'node:module';
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const proj4 = createRequire(import.meta.url)('proj4');
proj4.defs('EPSG:25831', '+proj=utm +zone=31 +ellps=GRS80 +units=m +no_defs +type=crs');
const utm = (lon, lat) => proj4('EPSG:4326', 'EPSG:25831', [lon, lat]);
/** lon/lat a `dE` m a l'est i `dN` m al nord (UTM) d'un punt */
const moved = ({ latitude, longitude }, dE, dN) => {
  const [e, n] = utm(longitude, latitude);
  const [lon, lat] = proj4('EPSG:25831', 'EPSG:4326', [e + dE, n + dN]);
  return { latitude: lat, longitude: lon };
};

const { context, page, check, finish, fails } = await start();
const home = { latitude: 41.3881, longitude: 2.1865 };
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const els = () => page.evaluate(() => window.__planView.getElements());
const pos = () => page.evaluate(() => window.__planView.position);
const center = () => page.evaluate(() => window.__planView.centerWorld());
const scr = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);
const chip = () => page.locator('[data-testid=gpschip]');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let rect;
async function tapWorld(x, y) {
  const s = await scr(x, y);
  await page.mouse.click(rect.x + s.x, rect.y + s.y);
}
/** espera que la posició del plànol compleixi `ok` (el GPS simulat arriba de manera asíncrona) */
async function waitPos(ok, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    const p = await pos();
    if (p && ok(p)) return p;
    await page.waitForTimeout(80);
  }
  throw new Error('la posició no ha arribat: ' + what);
}

try {
  // El navegador de proves no té bloqueig de pantalla: se'n posa un de fals per comprovar que es demana i s'allibera.
  await page.addInitScript(() => {
    window.__wl = [];
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type) => {
          window.__wl.push(type);
          const s = new EventTarget();
          s.release = async () => {
            window.__wl.push('release');
            s.dispatchEvent(new Event('release'));
          };
          return s;
        },
      },
    });
  });
  await context.setGeolocation({ ...home, accuracy: 5 });
  await captureCiutadella(page);
  rect = await page.locator('[data-testid=stage]').boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(150);
  const size = await page.evaluate(() => window.__planView.size);

  check(!(await chip().count()), 'Abans d\'activar-ho no hi ha cap xip de GPS');
  check(!(await page.locator('[data-testid=fab-here]').count()), 'Ni el botó «Afegeix aquí»');

  // ---------- 1) activar la ubicació ----------
  await page.click('[data-testid=tool-locate]');
  await page.waitForSelector('[data-testid=gpschip][data-state=on]', { timeout: 8000 });
  let p0 = await pos();
  check(!!p0, 'Surt el punt blau al plànol', p0 && `(${p0.x.toFixed(2)}, ${p0.y.toFixed(2)})`);
  check(p0.x > 0 && p0.y > 0 && p0.x < size.w && p0.y < size.h, 'I és dins de l\'àrea capturada');
  check((await page.textContent('[data-testid=gps-text]')).includes('5'), 'El xip mostra la precisió (±5 m)', await page.textContent('[data-testid=gps-text]'));
  check((await chip().getAttribute('data-quality')) === 'good', 'Precisió de 5 m = bona');
  check((await page.evaluate(() => window.__wl)).join() === 'screen', 'Mentre es segueix la posició, la pantalla no s\'apaga', (await page.evaluate(() => window.__wl)).join());

  // El punt ha de ser a la posició UTM real: es mou 20 m a l'est i 10 al nord i es comprova el desplaçament en el plànol
  const target = moved(home, 20, 10);
  await context.setGeolocation({ ...target, accuracy: 5 });
  const p1 = await waitPos((p) => dist(p, p0) > 5, 'moviment');
  check(Math.abs(p1.x - p0.x - 20) < 0.25 && Math.abs(p1.y - p0.y + 10) < 0.25, '20 m a l\'est i 10 al nord = x +20, y −10 al plànol', `Δ=(${(p1.x - p0.x).toFixed(2)}, ${(p1.y - p0.y).toFixed(2)})`);
  const sp = await scr(p1.x, p1.y);
  await page.screenshot({ path: `${SHOTS}/p3-1-dot.png` });
  check(sp.x > 0 && sp.x < rect.width && sp.y > 0 && sp.y < rect.height, 'El punt és visible a la pantalla', `(${sp.x.toFixed(0)}, ${sp.y.toFixed(0)}) px`);

  // ---------- 2) qualitat segons la precisió ----------
  await context.setGeolocation({ ...target, accuracy: 14 });
  await page.waitForFunction(() => document.querySelector('[data-testid=gps-text]')?.textContent?.includes('14'));
  check((await chip().getAttribute('data-quality')) === 'fair', 'Precisió de 14 m = acceptable');
  await context.setGeolocation({ ...target, accuracy: 60 });
  await page.waitForFunction(() => document.querySelector('[data-testid=gps-text]')?.textContent?.includes('60'));
  check((await chip().getAttribute('data-quality')) === 'poor', 'Precisió de 60 m = dolenta');
  await context.setGeolocation({ ...target, accuracy: 5 });
  await page.waitForFunction(() => document.querySelector('[data-testid=gps-text]')?.textContent?.includes('5'));

  // ---------- 3) segueix-me ----------
  await page.click('[data-testid=gps-follow]');
  let c = await center();
  check(dist(c, p1) < 0.5, 'Centra el plànol a la teva posició', `centre ${dist(c, p1).toFixed(2)} m de tu`);
  check(/\bon\b/.test((await page.getAttribute('[data-testid=gps-follow]', 'class')) ?? ''), 'El botó queda activat');
  const target2 = moved(target, 25, -15);
  await context.setGeolocation({ ...target2, accuracy: 5 });
  const p2 = await waitPos((p) => dist(p, p1) > 10, 'segon moviment');
  await page.waitForTimeout(150);
  c = await center();
  check(dist(c, p2) < 0.5, 'En caminar, el plànol et segueix', `centre ${dist(c, p2).toFixed(2)} m de tu`);
  // en moure el plànol a mà, deixa de seguir
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(150);
  check(!/\bon\b/.test((await page.getAttribute('[data-testid=gps-follow]', 'class')) ?? ''), 'Si mous el plànol a mà, deixa de seguir-te');
  const target3 = moved(target2, 30, 0);
  await context.setGeolocation({ ...target3, accuracy: 5 });
  const p3 = await waitPos((p) => dist(p, p2) > 10, 'tercer moviment');
  const c3 = await center();
  check(dist(c3, p3) > 5, 'I ja no et persegueix', `centre a ${dist(c3, p3).toFixed(1)} m`);

  // ---------- 4) afegeix aquí ----------
  await page.click('[data-testid=fab-here]');
  await page.waitForSelector('[data-testid=add-input]');
  check((await page.locator('[data-testid=recent]').count()) === 0, 'Sense historial, no hi ha «Recents»');
  await page.fill('[data-testid=add-input]', 'carpa');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ctxbar]');
  const carpa = (await els()).at(-1);
  check(carpa.item === 'carpa' && dist(carpa, p3) < 0.75, 'Una carpa queda on ets', `a ${dist(carpa, p3).toFixed(2)} m del punt blau`);
  await page.evaluate(() => window.__planView.select(null));

  // recents: al tornar a obrir, la carpa és a dalt
  await page.click('[data-testid=fab-here]');
  await page.waitForSelector('[data-testid=recent]');
  check((await page.locator('[data-testid=recent] [data-recent=carpa]').count()) === 1, 'Als «Recents» apareix la carpa');
  await page.click('[data-testid=recent] [data-recent=carpa]');
  await page.waitForSelector('[data-testid=ctxbar]');
  check((await els()).filter((e) => e.item === 'carpa').length === 2, 'Un toc als recents en crea una altra');
  await page.evaluate(() => window.__planView.select(null));

  // ---------- 5) correcció manual ----------
  await page.click('[data-testid=gps-calibrate]');
  await page.waitForSelector('[data-testid=calibbar]');
  check(!(await page.locator('[data-testid=fab-here]').count()), 'En corregir, no es poden afegir coses per error');
  const raw = await pos();
  await tapWorld(raw.x - 6, raw.y + 3); // "en realitat sóc 6 m més a l'oest i 3 més al sud"
  await page.waitForSelector('[data-testid=gps-offset]');
  const pc = await pos();
  check(dist(pc, { x: raw.x - 6, y: raw.y + 3 }) < 0.6, 'El punt blau es mou a on has tocat', `Δ=(${(pc.x - raw.x).toFixed(2)}, ${(pc.y - raw.y).toFixed(2)}) m`);
  check((await page.textContent('[data-testid=gps-offset]')).includes('Correcció'), 'Surt «Correcció x m»', (await page.textContent('[data-testid=gps-offset]')).trim());
  check(!(await page.locator('[data-testid=calibbar]').count()), 'Es tanca la barra de correcció');
  await page.screenshot({ path: `${SHOTS}/p3-2-calib.png` });
  // La correcció es manté en caminar
  const t4 = moved(target3, 10, 0);
  await context.setGeolocation({ ...t4, accuracy: 5 });
  const pc2 = await waitPos((p) => dist(p, pc) > 5, 'moviment amb correcció');
  check(Math.abs(pc2.x - pc.x - 10) < 0.3 && Math.abs(pc2.y - pc.y) < 0.3, 'En caminar 10 m a l\'est, la correcció es manté', `Δ=(${(pc2.x - pc.x).toFixed(2)}, ${(pc2.y - pc.y).toFixed(2)})`);
  // «Afegeix aquí» usa la posició corregida
  await page.click('[data-testid=fab-here]');
  await page.fill('[data-testid=add-input]', 'bidó');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ctxbar]');
  const bido = (await els()).at(-1);
  check(dist(bido, pc2) < 0.75, '«Afegeix aquí» fa servir la posició corregida', `a ${dist(bido, pc2).toFixed(2)} m`);
  await page.evaluate(() => window.__planView.select(null));
  // treure la correcció
  await page.click('[data-testid=gps-offset]');
  const pr = await waitPos((p) => dist(p, pc2) > 3, 'sense correcció');
  check(Math.abs(pr.x - (pc2.x + 6)) < 0.7 && Math.abs(pr.y - (pc2.y - 3)) < 0.7, 'Treure la correcció torna a la posició del GPS', `Δ=(${(pr.x - pc2.x).toFixed(2)}, ${(pr.y - pc2.y).toFixed(2)})`);
  check(!(await page.locator('[data-testid=gps-offset]').count()), 'Desapareix l\'indicador de correcció');

  // correcció absurda (> 200 m): es rebutja
  await page.click('[data-testid=gps-calibrate]');
  await page.evaluate(() => window.__planView.fit()); // tot el plànol a la vista, perquè el toc llunyà caigui a la pantalla
  await page.waitForTimeout(100);
  const far = size.w - pr.x > 230 ? { x: pr.x + 230, y: pr.y } : { x: pr.x - 230, y: pr.y };
  if (far.x > 0 && far.x < size.w) {
    await tapWorld(far.x, far.y);
    await page.waitForTimeout(150);
    const bar = (await page.locator('[data-testid=calibbar]').count()) ? await page.textContent('[data-testid=calibbar]') : '(la barra s\'ha tancat)';
    check(bar.includes('200'), 'Una correcció de més de 200 m es rebutja amb un avís', bar.trim().slice(0, 90));
  }
  await page.keyboard.press('Escape');
  check(!(await page.locator('[data-testid=calibbar]').count()), 'Escape cancel·la la correcció');

  // ---------- 6) fora de l'àrea capturada ----------
  const faraway = { latitude: 41.379, longitude: 2.14 }; // Sants, a uns 4 km
  await context.setGeolocation({ ...faraway, accuracy: 5 });
  await page.waitForFunction(() => document.querySelector('[data-testid=gps-text]')?.textContent?.includes('Fora'), null, { timeout: 6000 });
  check(true, 'Lluny de l\'àrea, el xip ho diu', (await page.textContent('[data-testid=gps-text]')).trim());
  check(!(await page.locator('[data-testid=fab-here]').count()), 'I no ofereix afegir-hi res');
  await context.setGeolocation({ ...home, accuracy: 5 });
  await page.waitForFunction(() => document.querySelector('[data-testid=gps-text]')?.textContent?.includes('±'), null, { timeout: 6000 });

  // ---------- 7) «On sóc» del selector fa servir la posició en viu ----------
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  await page.getByText('On sóc').click();
  await page.waitForSelector('[data-testid=add-input]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid=pickbar]', { state: 'detached' }).catch(() => {});

  // ---------- 8) aturar ----------
  await page.click('[data-testid=gps-stop]');
  check(!(await chip().count()) && (await pos()) === null, 'Aturar treu el xip i el punt');
  const wl = await page.evaluate(() => window.__wl);
  check(wl.join() === 'screen,release', 'La pantalla torna a poder apagar-se', wl.join());
  // els elements s'han desat (sense la posició, que no és part del plànol)
  const n = (await els()).length;
  await page.reload();
  await page.waitForFunction(() => !!window.__planView);
  await page.waitForTimeout(300);
  const nAfter = (await els()).length;
  check(nAfter === n && n >= 3, 'Els elements afegits al camp es conserven en recarregar', `${n} abans, ${nAfter} després`);
  check((await pos()) === null, 'La posició no es desa: en reobrir, la ubicació està apagada');

  // Regressió: un canvi fet just abans de tancar/recarregar (abans que dispari el desat diferit) no es pot perdre
  await page.evaluate(() => {
    const v = window.__planView;
    const c = v.centerWorld();
    v.addElements([{ id: 'ultim-segon', item: 'bido', kind: 'circle', x: c.x, y: c.y, w: 0.6, h: 0.6, rot: 0, label: 'Bidó' }]);
    location.reload(); // al mateix instant, sense deixar passar cap temporitzador
  });
  await page.waitForFunction(() => !!window.__planView);
  await page.waitForTimeout(300);
  check((await els()).some((e) => e.id === 'ultim-segon'), 'Un element afegit just abans de recarregar no es perd', `${(await els()).length} elements`);
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  await page.getByText('Al centre').click();
  await page.waitForSelector('[data-testid=recent] [data-recent=carpa]');
  check(true, 'Els «Recents» sobreviuen a recarregar');
  await page.keyboard.press('Escape');

  // ---------- 9) permís denegat ----------
  await context.clearPermissions();
  await page.click('[data-testid=tool-locate]');
  await page.waitForSelector('[data-testid=gpschip][data-state=denied]', { timeout: 8000 });
  check((await page.textContent('[data-testid=gps-text]')).includes('Permís'), 'Sense permís, ho explica', (await page.textContent('[data-testid=gps-text]')).trim());
  await page.click('[data-testid=gps-stop]');
  await context.grantPermissions(['geolocation']);
  await shot_done();
} catch (e) {
  console.log('✗ EXCEPCIÓ:', e.message.split('\n')[0]);
  fails.push('exception');
  await page.screenshot({ path: `${SHOTS}/p3-error.png` }).catch(() => {});
}
async function shot_done() {
  await page.screenshot({ path: `${SHOTS}/p3-3-end.png` });
}
await finish();
