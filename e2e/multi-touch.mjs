// Gestos tàctils de la selecció múltiple (events tàctils reals via CDP). Ús: npm run build && node e2e/multi-touch.mjs
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const { context, page, check, finish } = await start();
const cdp = await context.newCDPSession(page);
const els = () => page.evaluate(() => window.__planView.getElements());
const ids = () => page.evaluate(() => window.__planView.selectedIds);
const scr = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);
let rect;
const settle = () => page.waitForTimeout(250);
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: rect.x + p.x, y: rect.y + p.y, id: i + 1 })) });
async function fingerDrag(a, b, steps = 14) {
  await touch('touchStart', [a]);
  for (let i = 1; i <= steps; i++) await touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }]);
  await touch('touchEnd', []);
}
async function fingerTap(p) {
  await touch('touchStart', [p]);
  await touch('touchEnd', []);
}
const world = async (x, y) => scr(x, y);

try {
  await captureCiutadella(page);
  rect = await page.locator('[data-testid=stage]').boundingBox();
  const c = await page.evaluate(() => window.__planView.centerWorld());
  await page.evaluate(() => window.__planView.fit());
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100);
  await settle();
  await page.evaluate(([c]) => {
    const mk = (id, x, y, w, h, label) => ({ id, item: 'carpa', kind: 'rect', x: c.x + x, y: c.y + y, w, h, rot: 0, label });
    window.__planView.addElements([mk('c1', -12, -6, 3, 3, 'C1'), mk('c2', -2, -3, 3, 3, 'C2'), mk('c3', 14, -8, 3, 3, 'C3'), { ...mk('esc', 0, 14, 10, 6, 'ESC'), item: 'escenari' }]);
    window.__planView.select(null);
  }, [c]);
  await settle();

  // recuadre amb un dit
  await page.click('[data-testid=tool-select]');
  const a = await world(c.x - 20, c.y - 11);
  const b = await world(c.x + 20, c.y + 1);
  await fingerDrag(a, b);
  await settle();
  const m = (await ids()).sort().join();
  check(m === 'c1,c2,c3', 'Recuadre amb un dit (tàctil): marca les 3 carpes i no l\'escenari', m);

  // arrossegar una carpa seleccionada amb un dit: es mouen totes
  const before = await els();
  const s2 = await world(c.x - 2, c.y - 3);
  await fingerDrag(s2, { x: s2.x + 60, y: s2.y + 40 });
  await settle();
  const after = await els();
  const d = (l) => ({ dx: after.find((e) => e.label === l).x - before.find((e) => e.label === l).x, dy: after.find((e) => e.label === l).y - before.find((e) => e.label === l).y });
  const [d1, d2, d3] = ['C1', 'C2', 'C3'].map(d);
  check(Math.abs(d2.dx) > 3 && Math.abs(d2.dy) > 2, 'Arrossegar una carpa amb el dit la mou', `${d2.dx.toFixed(2)}, ${d2.dy.toFixed(2)}`);
  check(near(d1.dx, d2.dx) && near(d1.dy, d2.dy) && near(d3.dx, d2.dx) && near(d3.dy, d2.dy), 'Es mouen totes tres exactament igual');
  check(near(d('ESC').dx, 0) && near(d('ESC').dy, 0), 'L\'escenari no es mou');

  // dos dits: desplacen el mapa fins i tot amb l'eina «selecciona» (un dit marca recuadre)
  const p0 = await scr(c.x, c.y + 20);
  const f1 = { x: 400, y: 300 };
  const f2 = { x: 520, y: 300 };
  await touch('touchStart', [f1, f2]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [{ x: f1.x + i * 8, y: f1.y + i * 5 }, { x: f2.x + i * 8, y: f2.y + i * 5 }]);
  await touch('touchEnd', []);
  await settle();
  const p1 = await scr(c.x, c.y + 20);
  // el gest recorre (80, 50); el pessic perd els primers píxels mentre mesura la separació dels dits
  check(p1.x - p0.x > 40 && p1.x - p0.x < 90 && p1.y - p0.y > 20 && p1.y - p0.y < 60, 'Amb dos dits es mou el mapa en mode selecciona, en el sentit del gest', `Δ ${Math.round(p1.x - p0.x)}, ${Math.round(p1.y - p0.y)} (gest 80, 50)`);
  check((await ids()).length === 3, 'I la selecció es manté');

  // un dit sobre el buit en mode «selecciona» no mou el mapa
  const q0 = await scr(c.x, c.y + 20);
  await fingerDrag({ x: 100, y: 120 }, { x: 160, y: 170 });
  await settle();
  const q1 = await scr(c.x, c.y + 20);
  check(near(q0.x, q1.x, 0.5) && near(q0.y, q1.y, 0.5), 'Un dit sobre el buit no desplaça el mapa (marca un recuadre)');

  // agrupar i tocar amb el dit en mode normal
  await page.click('[data-testid=m-group]');
  await page.click('[data-testid=tool-select]'); // torna a «mou»
  await page.evaluate(() => window.__planView.select(null));
  await settle();
  const c1 = await els();
  const s1 = await scr(c1.find((e) => e.label === 'C1').x, c1.find((e) => e.label === 'C1').y);
  await fingerTap(s1);
  await settle();
  check((await ids()).length === 3, 'Un toc de dit sobre un membre selecciona tot el grup');
  await fingerTap(s1);
  await settle();
  check((await ids()).length === 1, 'Un segon toc l\'aïlla');
  await page.screenshot({ path: `${SHOTS}/m-touch.png` });
} catch (e) {
  check(false, 'Excepció: ' + e.message.split('\n')[0]);
  await page.screenshot({ path: `${SHOTS}/m-touch-error.png` }).catch(() => {});
}
await context.close();
await finish();
