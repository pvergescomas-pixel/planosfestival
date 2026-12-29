// Prova extrem a extrem de «duplica en fila». Ús: npm run build && node e2e/row.mjs
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const { context, page, check, finish } = await start();
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const els = () => page.evaluate(() => window.__planView.getElements());
const ids = () => page.evaluate(() => window.__planView.selectedIds);
const ghosts = () => page.evaluate(() => window.__planView.ghostCount());
const settle = () => page.waitForTimeout(250);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
const T = (id) => `[data-testid=${id}]`;
const setField = async (id, v) => {
  await page.fill(T(id), String(v));
  await page.press(T(id), 'Enter');
  await settle();
};
const sel = async (...list) => {
  await page.evaluate((l) => window.__planView.selectMany(l), list);
  await settle();
};
const openRow = async () => {
  await page.click((await page.locator(T('btn-row')).count()) ? T('btn-row') : T('m-row'));
  await page.waitForSelector(T('rowbar'));
  await settle();
};

try {
  await captureCiutadella(page);
  const c = await page.evaluate(() => window.__planView.centerWorld());
  await page.evaluate(() => window.__planView.fit());
  await settle();

  const mk = (id, item, x, y, w, h, label, o = {}) => ({ id, item, kind: 'rect', x: c.x + x, y: c.y + y, w, h, rot: 0, label, ...o });
  await page.evaluate(
    ([c]) => {
      window.__planView.addElements([
        { id: 'ch', item: 'cadira', kind: 'rect', x: c.x - 20, y: c.y - 10, w: 0.5, h: 0.5, rot: 0, label: 'Cadira' },
        { id: 'ca', item: 'carpa', kind: 'rect', x: c.x - 20, y: c.y + 5, w: 3, h: 3, rot: 0, label: 'Carpa' },
        { id: 'ta', item: 'taula', kind: 'rect', x: c.x + 5, y: c.y - 10, w: 1.8, h: 0.8, rot: 0, label: 'Taula' },
        { id: 'vl', item: 'vall', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'Vall', points: [c.x + 5, c.y + 5, c.x + 15, c.y + 5] },
        { id: 'tr', item: 'carpa', kind: 'rect', x: c.x + 20, y: c.y - 10, w: 4, h: 2, rot: 30, label: 'Torta' },
        { id: 'm1', item: 'cadira', kind: 'rect', x: c.x + 25, y: c.y + 10, w: 0.5, h: 0.5, rot: 0, label: 'M1' },
        { id: 'm2', item: 'taula', kind: 'rect', x: c.x + 25, y: c.y + 12, w: 1.8, h: 0.8, rot: 0, label: 'M2' },
      ]);
      window.__planView.select(null);
    },
    [c],
  );
  await settle();
  const base = (await els()).find((e) => e.id === 'ch');
  const n0 = (await els()).length;
  // zoom a unes desenes de píxels per metre al voltant de la cadira, com treballaria una persona de debò
  const stage = await page.locator(T('stage')).boundingBox();
  const s0 = await page.evaluate((p) => window.__planView.worldToScreen(p.x, p.y), { x: base.x + 3, y: base.y + 2 });
  await page.mouse.move(stage.x + s0.x, stage.y + s0.y);
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(400);
  console.log('zoom', (await page.evaluate(() => window.__planView.scale)).toFixed(1), 'px/m');

  // ---------- obrir el panell ----------
  await page.evaluate(() => window.__planView.select('ch'));
  await settle();
  check((await page.locator(T('btn-row')).count()) === 1, 'Amb un element seleccionat hi ha el botó «En fila»');
  await page.click(T('btn-row'));
  await page.waitForSelector(T('rowbar'));
  await settle();
  check((await page.locator(T('ctxbar')).count()) === 0, 'El panell substitueix la barra d\'edició');
  check((await page.locator(T('fab-add')).count()) === 0, 'I amaga el botó d\'afegir (no es trepitgen)');
  check((await ghosts()) === 4, 'Per defecte (5 per fila) es dibuixen 4 còpies', String(await ghosts()));
  const stepTxt = await page.textContent(T('row-step'));
  check(/0,7 m/.test(stepTxt), 'El pas és mida + separació: 0,5 + 0,2 = 0,7 m', stepTxt);
  await shot('r-1-panel');

  // ---------- canviar opcions: l'esbós i el pas segueixen ----------
  await setField('row-per', 6);
  check((await ghosts()) === 5, 'Amb 6 per fila: 5 esbossos', String(await ghosts()));
  await setField('row-gap', '1');
  check(/1,5 m/.test(await page.textContent(T('row-step'))), 'Amb 1 m de separació el pas és 1,5 m', await page.textContent(T('row-step')));
  check((await page.locator(T('row-rowgap')).count()) === 0, 'Amb una sola fila no es demana la separació entre files');
  check((await els()).length === n0, 'Mentre es tria no es crea res');

  // ---------- crear ----------
  await page.click(T('row-make'));
  await settle();
  let all = await els();
  const row = all.filter((e) => e.label === 'Cadira');
  check(row.length === 6, 'Crea 5 còpies: 6 cadires en total', String(row.length));
  const xs = row.map((e) => e.x).sort((a, b) => a - b);
  check(xs.every((x, i) => near(x, base.x + i * 1.5)), 'Queden cada 1,5 m cap a la dreta', xs.map((x) => (x - base.x).toFixed(2)).join(' '));
  check(row.every((e) => near(e.y, base.y) && e.w === 0.5 && e.rot === 0 && e.label === 'Cadira'), 'Mateixa alçada, mida, gir i nom');
  check(new Set(all.map((e) => e.id)).size === all.length, 'Tots els ids són únics');
  const g = row[0].group;
  check(!!g && row.every((e) => e.group === g), 'Per defecte queden en un sol grup (la fila es mou sencera)');
  check((await ids()).length === 6, 'Queda seleccionada tota la fila', String((await ids()).length));
  check((await page.locator(T('rowbar')).count()) === 0 && (await page.locator(T('multibar')).count()) === 1, 'El panell es tanca i surt la barra de selecció múltiple');
  check((await ghosts()) === 0, 'Els esbossos desapareixen');
  await shot('r-2-created');

  // ---------- un sol pas d'historial ----------
  await page.click(T('btn-undo'));
  await settle();
  check((await els()).length === n0, 'Un sol «desfés» treu tota la fila', String((await els()).length));
  await page.click(T('btn-redo'));
  await settle();
  check((await els()).length === n0 + 5, 'I «refés» la torna', String((await els()).length));

  // ---------- graella ----------
  await page.evaluate(() => window.__planView.select('ca'));
  await settle();
  await openRow();
  await setField('row-per', 3);
  await setField('row-rows', 2);
  await setField('row-gap', 1);
  check((await page.locator(T('row-rowgap')).count()) === 1, 'Amb dues files surt la separació entre files');
  await setField('row-rowgap', 2);
  check((await ghosts()) === 5, 'Graella 3 × 2: 5 esbossos', String(await ghosts()));
  check(/4 × 5 m/.test(await page.textContent(T('row-step'))), 'Pas 4 × 5 m (3+1 i 3+2)', await page.textContent(T('row-step')));
  await page.uncheck(T('row-group'));
  await page.click(T('row-make'));
  await settle();
  all = await els();
  const carpes = all.filter((e) => e.item === 'carpa' && e.label === 'Carpa');
  const ca0 = base ? all.find((e) => e.id === 'ca') : null;
  check(carpes.length === 6, '6 carpes en graella', String(carpes.length));
  const spots = new Set(carpes.map((e) => `${Math.round(e.x - ca0.x)},${Math.round(e.y - ca0.y)}`));
  check(['0,0', '4,0', '8,0', '0,5', '4,5', '8,5'].every((k) => spots.has(k)), 'Queden a 4 m en horitzontal i 5 m en vertical', [...spots].join(' '));
  check(carpes.every((e) => !e.group), 'Sense «agrupa-ho tot» no es crea cap grup');
  // tot el que s'acaba de crear s'ha de veure, no quedar sota la barra de baix
  const seen = await page.evaluate(() => {
    const v = window.__planView;
    const sel = v.getElements().filter((e) => v.selectedIds.includes(e.id));
    const a = v.worldToScreen(Math.min(...sel.map((e) => e.x - e.w / 2)), Math.min(...sel.map((e) => e.y - e.h / 2)));
    const b = v.worldToScreen(Math.max(...sel.map((e) => e.x + e.w / 2)), Math.max(...sel.map((e) => e.y + e.h / 2)));
    return { a, b, n: sel.length };
  });
  const barTop = (await page.locator(T('multibar')).boundingBox()).y - stage.y;
  check(seen.n === 6 && seen.a.x >= 0 && seen.a.y >= 0 && seen.b.x <= stage.width && seen.b.y <= barTop, 'Després de crear, la graella sencera es veu per sobre de la barra', `baix de la graella ${seen.b.y.toFixed(0)} px, barra a ${barTop.toFixed(0)} px`);
  await shot('r-3-grid');

  // ---------- direcció cap avall i selecció de diversos elements ----------
  await sel('m1', 'm2');
  await openRow();
  check((await page.locator(T('row-group')).count()) === 1, 'Dos elements sense grup: es pot agrupar');
  await setField('row-per', 3);
  await setField('row-rows', 1);
  await setField('row-gap', 0.5);
  await page.click(T('row-dir-d'));
  await settle();
  check(near(parseFloat((await page.inputValue(T('row-angle'))).replace(',', '.')), 90, 0.01), 'Les fletxes posen l\'angle (cap avall = 90°)', await page.inputValue(T('row-angle')));
  check((await ghosts()) === 4, '2 elements × 2 còpies = 4 esbossos', String(await ghosts()));
  await page.click(T('row-make'));
  await settle();
  all = await els();
  const m2s = all.filter((e) => e.label === 'M2').sort((a, b) => a.y - b.y);
  const m1s = all.filter((e) => e.label === 'M1').sort((a, b) => a.y - b.y);
  // la caixa de {cadira + taula} va de 9,75 a 12,4 m (2,65 m) i s'hi afegeix 0,5 m d'espai
  check(m2s.length === 3 && m2s.every((t) => near(t.x, m2s[0].x)) && near(m2s[1].y - m2s[0].y, 3.15) && near(m2s[2].y - m2s[1].y, 3.15), 'Tres taules en vertical, una cada 3,15 m', m2s.map((t) => t.y.toFixed(2)).join(' '));
  check(m1s.length === 3 && near(m1s[1].y - m1s[0].y, 3.15), 'Les cadires de la mateixa selecció es repeteixen alhora i amb la mateixa posició relativa');
  check(near(m2s[1].y - m1s[1].y, m2s[0].y - m1s[0].y), 'Conserven la distància entre elles');
  const g2 = m1s[0].group;
  check(!!g2 && [...m1s, ...m2s].every((e) => e.group === g2), 'I tot queda en un sol grup nou');

  // ---------- una vall: files de valls paral·leles ----------
  await sel('vl');
  await openRow();
  await page.click(T('row-dir-d'));
  await setField('row-per', 3);
  await setField('row-gap', 4);
  await page.click(T('row-make'));
  await settle();
  const valls = (await els()).filter((e) => e.item === 'vall').sort((a, b) => a.points[1] - b.points[1]);
  check(valls.length === 3 && near(valls[1].points[1] - valls[0].points[1], 4) && near(valls[2].points[1] - valls[1].points[1], 4), 'Tres valls paral·leles cada 4 m', valls.map((v) => v.points[1].toFixed(2)).join(' '));
  check(valls.every((v) => near(v.points[2] - v.points[0], 10)), 'Cadascuna conserva la llargada (10 m)');

  // ---------- seguir el gir de l'element ----------
  await page.evaluate(() => window.__planView.select('tr'));
  await settle();
  await openRow();
  check((await page.locator(T('row-dir-own')).count()) === 1, 'Un element girat ofereix «Com l\'element»');
  await page.click(T('row-dir-own'));
  await setField('row-per', 2);
  await setField('row-gap', 1);
  await page.click(T('row-make'));
  await settle();
  const tortes = (await els()).filter((e) => e.label === 'Torta');
  const dx = tortes[1].x - tortes[0].x;
  const dy = tortes[1].y - tortes[0].y;
  check(near(Math.hypot(dx, dy), 5, 0.02) && near((Math.atan2(dy, dx) * 180) / Math.PI, 30, 0.1), 'Segueix els 30° de l\'element, amb 5 m (4 d\'ample + 1)', `${Math.hypot(dx, dy).toFixed(2)} m a ${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)}°`);
  check(tortes.every((t) => t.rot === 30), 'Les còpies conserven el gir');

  // ---------- límit ----------
  // la cadira queda a baix de tot de la pantalla: en obrir el panell s'ha de poder veure
  await page.evaluate((b) => {
    window.__planView.centerOn({ x: b.x + 3, y: b.y - 15 });
    window.__planView.select('ch');
  }, base);
  await settle();
  const lowY = (await page.evaluate((b) => window.__planView.worldToScreen(b.x, b.y).y, base));
  await openRow();
  const panelTop = (await page.locator(T('rowbar')).boundingBox()).y - stage.y;
  const nowY = await page.evaluate((b) => window.__planView.worldToScreen(b.x, b.y).y, base);
  check(lowY > panelTop - 20 && nowY < panelTop - 10, 'Si l\'element quedava sota el panell, en obrir-lo la vista el mostra', `abans a ${lowY.toFixed(0)} px, ara a ${nowY.toFixed(0)} px, panell a ${panelTop.toFixed(0)} px`);
  await setField('row-per', 200);
  await setField('row-rows', 5);
  check((await page.locator(T('row-make')).isDisabled()) && (await page.locator(T('row-warn')).count()) === 1, 'Passar-se del límit desactiva el botó i ho explica', await page.textContent(T('row-warn')));
  check((await ghosts()) === 0, 'I no es dibuixa res');
  await setField('row-per', 1);
  await setField('row-rows', 1);
  check((await page.locator(T('row-make')).isDisabled()) && /més d/.test(await page.textContent(T('row-warn'))), 'Amb 1 × 1 tampoc no hi ha res a fer');

  // ---------- cancel·lar i canviar de selecció ----------
  const nBefore = (await els()).length;
  await setField('row-per', 4);
  check((await ghosts()) === 3, 'Es recorden les opcions mentre l\'app és oberta i es veu l\'esbós');
  await page.click(T('row-cancel'));
  await settle();
  check((await page.locator(T('rowbar')).count()) === 0 && (await ghosts()) === 0 && (await els()).length === nBefore, 'Cancel·la: tanca, esborra l\'esbós i no crea res');
  await page.click(T('btn-row'));
  await page.waitForSelector(T('rowbar'));
  await page.click(T('row-per')); // amb el cursor dins d'un camp (com amb teclat extern a l'ordinador)
  await page.keyboard.press('Escape');
  await settle();
  check((await page.locator(T('rowbar')).count()) === 0 && (await ghosts()) === 0, 'Escape des d\'un camp del panell el tanca');
  await page.click(T('btn-row'));
  await page.waitForSelector(T('rowbar'));
  await page.evaluate(() => window.__planView.select('ta'));
  await settle();
  check((await page.locator(T('rowbar')).count()) === 0 && (await ghosts()) === 0, 'Si es canvia la selecció, el panell es tanca sol i s\'esborra l\'esbós');

  // ---------- durabilitat ----------
  await page.evaluate(() => window.__planView.select('ch'));
  await page.waitForTimeout(800);
  const grupBefore = (await els()).find((e) => e.id === 'ch').group;
  await page.reload();
  await page.waitForFunction(() => window.__planView && window.__planView.getElements().length > 0);
  const reloaded = await els();
  check(reloaded.length === nBefore, 'Tot sobreviu a recarregar', `${reloaded.length} elements`);
  check(!!grupBefore && reloaded.filter((e) => e.group === grupBefore).length === 6, 'I el grup de la fila també', String(reloaded.filter((e) => e.group === grupBefore).length));

  // ---------- disposició a una tauleta vertical ----------
  await page.setViewportSize({ width: 800, height: 1100 });
  await settle();
  await page.evaluate(() => window.__planView.select('ca'));
  await settle();
  await openRow();
  await setField('row-rows', 2);
  const box = await page.locator(T('rowbar')).boundingBox();
  const vp = page.viewportSize();
  check(box.x >= 0 && box.x + box.width <= vp.width + 0.5 && box.y + box.height <= vp.height + 0.5, 'El panell cap a la pantalla en vertical (800 px)', JSON.stringify(box));
  const over = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid=rowbar]');
    return [...bar.querySelectorAll('button,input,label')].filter((n) => n.getBoundingClientRect().right > bar.getBoundingClientRect().right + 1).length;
  });
  check(over === 0, 'Cap control surt per la dreta del panell', String(over));
  await shot('r-4-portrait');
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle();
  await shot('r-5-landscape');
} catch (err) {
  check(false, 'Excepció: ' + err.message.split('\n')[0]);
  await shot('r-error').catch(() => {});
}
await context.close();
await finish();
