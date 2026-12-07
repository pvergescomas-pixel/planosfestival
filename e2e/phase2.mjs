// Prova extrem a extrem de la Fase 2 (editor d'elements). Ús: npm run build && node e2e/phase2.mjs
import { createRequire } from 'node:module';
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const proj4 = createRequire(import.meta.url)('proj4');
proj4.defs('EPSG:25831', '+proj=utm +zone=31 +ellps=GRS80 +units=m +no_defs +type=crs');

const { context, page, check, finish, fails } = await start();
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const els = () => page.evaluate(() => window.__planView.getElements());
const view = (fn, arg) => page.evaluate(([f, a]) => new Function('v', 'a', `return (${f})(v, a)`)(window.__planView, a), [fn.toString(), arg]);
let rect;
const center = () => view((v) => v.centerWorld());
const scr = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** toc amb ratolí en un punt del món */
async function tapWorld(x, y) {
  const s = await scr(x, y);
  await page.mouse.click(rect.x + s.x, rect.y + s.y);
}
async function dragScreen(from, to, steps = 10) {
  await page.mouse.move(rect.x + from.x, rect.y + from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(rect.x + from.x + ((to.x - from.x) * i) / steps, rect.y + from.y + ((to.y - from.y) * i) / steps);
  await page.mouse.up();
}
/** FAB → triar punt → escriure → Enter. Torna l'últim element afegit. */
async function addAt(c, dx, dy, text) {
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  await tapWorld(c.x + dx, c.y + dy);
  await page.waitForSelector('[data-testid=add-input]');
  await page.fill('[data-testid=add-input]', text);
  await page.keyboard.press('Enter');
}
const last = async () => (await els()).at(-1);

try {
  await captureCiutadella(page);
  check(true, 'Captura feta i editor obert');

  // zoom per treballar còmode (~4-5 px/m)
  rect = await page.locator('[data-testid=stage]').boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(200);
  const sc0 = await view((v) => v.scale);
  check(sc0 > 3 && sc0 < 9, 'Zoom de treball', `${sc0.toFixed(1)} px/m`);
  const c = await center();

  // ---------- 1) el flux principal: triar punt → escriure → apareix a escala ----------
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  check(true, 'El botó "Afegir" demana triar un punt');
  await tapWorld(c.x - 30, c.y - 15);
  await page.waitForSelector('[data-testid=add-input]');
  check(await page.evaluate(() => document.activeElement?.dataset?.testid === 'add-input'), 'El camp de text té el focus (surt el teclat)');
  await page.fill('[data-testid=add-input]', 'carpa 3x3');
  const sugg0 = await page.textContent('[data-testid=sugg] li:first-child');
  check(/Carpa/.test(sugg0) && /3 × 3 m/.test(sugg0), 'El suggeriment mostra "Carpa 3 × 3 m"', sugg0.replace(/\s+/g, ' ').trim());
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ctxbar]');
  let e1 = await last();
  check(e1?.item === 'carpa' && e1.w === 3 && e1.h === 3 && e1.kind === 'rect', 'Es crea una carpa de 3 × 3 m', JSON.stringify({ w: e1?.w, h: e1?.h }));
  check(Math.abs(e1.x - (c.x - 30)) < 0.6 && Math.abs(e1.y - (c.y - 15)) < 0.6, 'Queda centrada on has tocat (amb imant)', `(${e1.x}, ${e1.y}) vs (${(c.x - 30).toFixed(1)}, ${(c.y - 15).toFixed(1)})`);
  check((await els()).length === 1, 'Un sol element');
  check((await page.inputValue('[data-testid=f-label]')) === 'Carpa', 'La barra d\'edició mostra el nom');

  // ---------- 2) ajustar amb números ----------
  await page.fill('[data-testid=f-w]', '4,5');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  e1 = await last();
  check(e1.w === 4.5 && e1.h === 3, 'Canviar l\'ample a 4,5 m', `${e1.w} × ${e1.h}`);
  await page.fill('[data-testid=f-rot]', '90');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  e1 = await last();
  check(e1.rot === 90, 'Girar 90°', String(e1.rot));
  await page.fill('[data-testid=f-label]', 'Carpa producció');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  check((await last()).label === 'Carpa producció', 'Canviar el nom');

  // ---------- 3) desfer / refer ----------
  await page.click('[data-testid=btn-undo]');
  check((await last()).label === 'Carpa', 'Desfés restaura el nom anterior');
  await page.click('[data-testid=btn-undo]');
  check((await last()).rot === 0, 'Desfés restaura el gir');
  await page.click('[data-testid=btn-redo]');
  await page.click('[data-testid=btn-redo]');
  const r2 = await last();
  check(r2.rot === 90 && r2.label === 'Carpa producció', 'Refés ho torna a aplicar');

  // ---------- 4) quantitats i tot el catàleg que has demanat ----------
  await addAt(c, -30, 0, '4 cadires');
  let all = await els();
  check(all.filter((e) => e.item === 'cadira').length === 4, '"4 cadires" crea 4 cadires', all.map((e) => e.item).join(','));
  const ch = all.filter((e) => e.item === 'cadira');
  check(ch.every((e) => e.w === 0.5 && e.h === 0.5) && new Set(ch.map((e) => e.id)).size === 4, 'Cadires de 0,5 × 0,5 m i amb identificadors diferents');

  const words = [
    ['escenari 10x8', 'escenari', 20, -15],
    ['bidó 0,8', 'bido', 0, -15],
    ['barra', 'barra', -40, 15],
    ['food truck', 'food-truck', -25, 15],
    ['generador', 'generador', -10, 15],
    ['bany', 'wc', 5, 15],
    ['altaveu', 'altaveu', 15, 15],
    ['llum', 'llum', 22, 15],
    ['taula alta', 'taula-alta', 30, 15],
    ['market', 'mercat', 42, 15],
    ['taula', 'taula', -40, 27],
    ['accés', 'acces', 0, 27],
  ];
  for (const [text, item, dx, dy] of words) {
    await addAt(c, dx, dy, text);
    const e = await last();
    check(e?.item === item, `"${text}" → ${item}`, `${e?.w}×${e?.h} ${e?.kind}`);
    await page.evaluate(() => window.__planView.select(null));
  }
  all = await els();
  const esc = all.find((e) => e.item === 'escenari');
  const bid = all.find((e) => e.item === 'bido');
  check(esc.w === 10 && esc.h === 8, 'Escenari 10 × 8 m');
  check(bid.kind === 'circle' && bid.w === 0.8 && bid.h === 0.8, 'Bidó circular de 0,8 m de diàmetre');
  await shot('p2-1-elements');

  // ---------- 5) vall: punt a punt, amb longitud ----------
  await page.click('[data-testid=fab-add]');
  await tapWorld(c.x - 50, c.y + 34);
  await page.fill('[data-testid=add-input]', 'vall');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=drawbar]');
  check(true, 'Escriure "vall" entra en mode dibuix');
  for (const [dx, dy] of [[50, 34], [50, 40]]) await tapWorld(c.x + dx, c.y + dy);
  const dtxt = (await page.textContent('[data-testid=drawbar] p')).replace(/\s+/g, ' ');
  check(/3 punts/.test(dtxt) && /m/.test(dtxt), 'La barra mostra punts i longitud mentre dibuixes', dtxt.trim());
  await shot('p2-2-drawing');
  await page.click('[data-testid=btn-done]');
  await page.waitForSelector('[data-testid=ctxbar]');
  const fence = await last();
  check(fence.item === 'vall' && fence.kind === 'line' && fence.points.length === 6, 'La vall queda amb 3 punts');
  let exp = 0;
  for (let i = 0; i + 3 < fence.points.length; i += 2) exp += Math.hypot(fence.points[i + 2] - fence.points[i], fence.points[i + 3] - fence.points[i + 1]);
  const statTxt = await page.textContent('[data-testid=stat]');
  check(exp > 100 && exp < 112 && statTxt.includes(String(Math.round(exp))), 'La longitud mostrada és la dels punts (≈ 106 m)', `${exp.toFixed(1)} m → "${statTxt.replace(/\s+/g, ' ').trim()}"`);

  // ---------- 6) editar la vall: vèrtexs ----------
  const pts0 = fence.points;
  const mid = { x: (pts0[0] + pts0[2]) / 2, y: (pts0[1] + pts0[3]) / 2 };
  await tapWorld(mid.x, mid.y); // toc al "+" del primer tram
  await page.waitForTimeout(100);
  let f2 = (await els()).find((e) => e.id === fence.id);
  check(f2.points.length === 8, 'Tocar un "+" afegeix un vèrtex', `${f2.points.length / 2} punts`);
  // arrossega aquest vèrtex nou 30 px avall
  const vtx = await scr(f2.points[2], f2.points[3]);
  await dragScreen(vtx, { x: vtx.x, y: vtx.y + 30 });
  f2 = (await els()).find((e) => e.id === fence.id);
  check(Math.abs(f2.points[3] - (pts0[1] + 30 / (await view((v) => v.scale)))) < 0.7, 'Arrossegar un vèrtex el mou', `y=${f2.points[3]} (era ${pts0[1]})`);
  const delBtn = page.locator('[data-testid=btn-delvertex]');
  check(await delBtn.isEnabled(), '«Esborra punt» s\'activa en tocar un vèrtex');
  await delBtn.click();
  f2 = (await els()).find((e) => e.id === fence.id);
  check(f2.points.length === 6, 'Esborrar el punt el treu', `${f2.points.length / 2} punts`);

  // ---------- 7) zona amb superfície ----------
  await page.evaluate(() => window.__planView.select(null));
  await page.click('[data-testid=fab-add]');
  await tapWorld(c.x - 20, c.y - 45);
  await page.fill('[data-testid=add-input]', 'zona vip');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=drawbar]');
  for (const [dx, dy] of [[0, -45], [0, -30], [-20, -30]]) await tapWorld(c.x + dx, c.y + dy);
  await page.click('[data-testid=btn-done]');
  await page.waitForSelector('[data-testid=ctxbar]');
  const zone = await last();
  check(zone.kind === 'area' && zone.item === 'zona-vip', 'Zona VIP creada');
  const st2 = await page.textContent('[data-testid=stat]');
  check(/300/.test(st2) && /70/.test(st2), 'Superfície 20 × 15 = 300 m² i perímetre 70 m', st2.replace(/\s+/g, ' '));

  // un cable
  await page.evaluate(() => window.__planView.select(null));
  await page.click('[data-testid=fab-add]');
  await tapWorld(c.x - 10, c.y + 21);
  await page.fill('[data-testid=add-input]', 'cablejat');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=drawbar]');
  await tapWorld(c.x + 30, c.y + 21);
  await page.click('[data-testid=btn-done]');
  const cable = await last();
  check(cable.item === 'cable' && cable.points.length === 4, 'Cablejat elèctric amb 2 punts');
  await page.evaluate(() => window.__planView.select(null));
  await shot('p2-3-all');

  // ---------- 8) seleccionar tocant, moure, no moure per accident ----------
  const gen = (await els()).find((e) => e.item === 'generador');
  await tapWorld(gen.x, gen.y);
  await page.waitForSelector('[data-testid=ctxbar]');
  check((await view((v) => v.selectedId)) === gen.id, 'Tocar un element el selecciona');
  await page.evaluate(() => window.__planView.select(null));

  // arrossegar un element NO seleccionat desplaça el plànol, no l'element
  const o0 = await scr(0, 0);
  const gs = await scr(gen.x, gen.y);
  await dragScreen(gs, { x: gs.x + 40, y: gs.y + 20 });
  const o1 = await scr(0, 0);
  const gen1 = (await els()).find((e) => e.id === gen.id);
  check(gen1.x === gen.x && gen1.y === gen.y && Math.abs(o1.x - o0.x - 40) < 8, 'Un element sense seleccionar no es mou per accident (es desplaça el plànol)', `Δplànol=(${(o1.x - o0.x).toFixed(0)},${(o1.y - o0.y).toFixed(0)})`);

  // seleccionar i arrossegar: es mou
  const scNow = await view((v) => v.scale);
  const gs2 = await scr(gen.x, gen.y);
  await page.mouse.click(rect.x + gs2.x, rect.y + gs2.y);
  await page.waitForSelector('[data-testid=ctxbar]');
  await dragScreen(gs2, { x: gs2.x + 50, y: gs2.y });
  const gen2 = (await els()).find((e) => e.id === gen.id);
  check(Math.abs(gen2.x - gen.x - 50 / scNow) < 0.7 && Math.abs(gen2.y - gen.y) < 0.4, 'Un element seleccionat s\'arrossega', `Δx=${(gen2.x - gen.x).toFixed(2)} m, esperat ${(50 / scNow).toFixed(2)}`);

  // redimensionar arrossegant un ancoratge (cantonada inferior dreta)
  const br = await page.evaluate(() => window.__planView.anchorPos('bottom-right'));
  check(!!br, 'Amb l\'element petit a pantalla, els ancoratges queden fora del cos (queden només les cantonades)');
  const gBox = await scr(gen2.x, gen2.y);
  check(br && Math.hypot(br.x - gBox.x, br.y - gBox.y) > 18, 'L\'ancoratge no tapa el centre de l\'element', br ? `${Math.hypot(br.x - gBox.x, br.y - gBox.y).toFixed(0)} px del centre` : '');
  check(!(await page.evaluate(() => window.__planView.anchorPos('middle-right'))), 'Els ancoratges laterals s\'amaguen en elements petits');
  await dragScreen(br, { x: br.x + 40, y: br.y });
  const gen3 = (await els()).find((e) => e.id === gen.id);
  check(Math.abs(gen3.w - (gen2.w + 40 / scNow)) < 0.35, 'Arrossegar la cantonada n\'amplia el generador', `${gen2.w} → ${gen3.w} m (esperat ≈ ${(gen2.w + 40 / scNow).toFixed(2)})`);
  await shot('p2-4-selected');

  // duplicar i esborrar
  const nBefore = (await els()).length;
  await page.click('[data-testid=btn-dup]');
  check((await els()).length === nBefore + 1, 'Duplica');
  await page.click('[data-testid=btn-del]');
  check((await els()).length === nBefore, 'Esborra');
  await page.click('[data-testid=btn-undo]');
  check((await els()).length === nBefore + 1, 'Desfés l\'esborrat');
  await page.click('[data-testid=btn-undo]');
  check((await els()).length === nBefore, 'Desfés el duplicat');

  // ---------- 9) GPS: afegir "on sóc" ----------
  await page.evaluate(() => window.__planView.select(null));
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  await page.getByText('On sóc').click();
  await page.waitForSelector('[data-testid=add-input]');
  await page.fill('[data-testid=add-input]', 'punt aigua');
  await page.keyboard.press('Enter');
  const water = await last();
  const base = await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('planol-festival'); r.onsuccess = () => res(r.result); });
    return new Promise((res) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result[0].base); });
  });
  const [E, N] = proj4('EPSG:4326', 'EPSG:25831', [2.1865, 41.3881]);
  const ex = E - base.bbox.minE;
  const ey = base.bbox.maxN - N;
  check(water.item === 'aigua' && Math.abs(water.x - ex) < 0.2 && Math.abs(water.y - ey) < 0.2, 'Afegir amb el GPS situa l\'element on ets', `(${water.x}, ${water.y}) vs (${ex.toFixed(2)}, ${ey.toFixed(2)})`);

  // ---------- 10) resum ----------
  await page.evaluate(() => window.__planView.select(null));
  await page.click('[data-testid=tool-summary]');
  await page.waitForSelector('[data-testid=summary]');
  const sum = (await page.textContent('[data-testid=summary]')).replace(/\s+/g, ' ');
  check(/Cadira\s*× 4/.test(sum) && /Carpa\s*× 1/.test(sum) && /Vall\s*[\d.,]+ m/.test(sum) && /300 m²/.test(sum), 'El resum compta unitats, metres de vall i m² de zona', sum.slice(0, 230));
  await shot('p2-5-summary');
  await page.click('[data-testid=tool-summary]');

  // ---------- 11) persistència ----------
  const before = await els();
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('[data-testid=scalebar]');
  await page.waitForFunction(() => window.__planView && window.__planView.getElements().length > 0);
  const after = await els();
  check(JSON.stringify(after) === JSON.stringify(before), 'Després de recarregar, tots els elements són igual', `${after.length} elements`);
  await shot('p2-6-reloaded');

  // vista general amb tots els elements
  await page.click('[data-testid=tool-fit]');
  await shot('p2-7-fit');

} catch (e) {
  console.log('✗ EXCEPCIÓ:', e.message.split('\n').slice(0, 3).join(' | '));
  await page.screenshot({ path: `${SHOTS}/p2-error.png` }).catch(() => {});
  fails.push('exception');
}
await finish();
