// Prova extrem a extrem de la selecció múltiple i els grups. Ús: npm run build && node e2e/multi.mjs
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const { context, page, check, finish } = await start();
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const els = () => page.evaluate(() => window.__planView.getElements());
const ids = () => page.evaluate(() => window.__planView.selectedIds);
const scr = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);
let rect;
const byLabel = (list, l) => list.find((e) => e.label === l);
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

async function tapWorld(x, y) {
  const s = await scr(x, y);
  await page.mouse.click(rect.x + s.x, rect.y + s.y);
}
async function dragWorld(from, to, steps = 12) {
  const a = await scr(from.x, from.y);
  const b = await scr(to.x, to.y);
  await page.mouse.move(rect.x + a.x, rect.y + a.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(rect.x + a.x + ((b.x - a.x) * i) / steps, rect.y + a.y + ((b.y - a.y) * i) / steps);
  await page.mouse.up();
}
const settle = () => page.waitForTimeout(250);
const clearSel = async () => {
  await page.evaluate(() => window.__planView.select(null));
  await settle();
};

try {
  await captureCiutadella(page);
  rect = await page.locator('[data-testid=stage]').boundingBox();
  const c = await page.evaluate(() => window.__planView.centerWorld());
  // zoom que deixi uns 70 m a la vista: elements ben tocables
  await page.evaluate(() => window.__planView.fit());
  // acostem el zoom (roda del ratolí) fins a uns pocs px per metre: com treballaria una persona de debò
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(300);
  console.log('zoom', ((await page.evaluate(() => window.__planView.scale)) ).toFixed(2), 'px/m');

  // ---------- escenari de proves ----------
  await page.evaluate(
    ([c]) => {
      const mk = (id, item, x, y, w, h, label) => ({ id, item, kind: 'rect', x: c.x + x, y: c.y + y, w, h, rot: 0, label });
      window.__planView.addElements([
        mk('c1', 'carpa', -12, -6, 3, 3, 'C1'),
        mk('c2', 'carpa', -2, -3, 3, 3, 'C2'),
        mk('c3', 'carpa', 14, -8, 3, 3, 'C3'),
        mk('esc', 'escenari', 0, 14, 10, 6, 'ESC'),
        { id: 'vall', item: 'vall', kind: 'line', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'VALL', points: [c.x - 25, c.y - 18, c.x + 25, c.y - 18] },
        { id: 'zona', item: 'zona', kind: 'area', x: 0, y: 0, w: 0, h: 0, rot: 0, label: 'ZONA', points: [c.x + 18, c.y + 8, c.x + 28, c.y + 8, c.x + 28, c.y + 18, c.x + 18, c.y + 18] },
      ]);
      window.__planView.select(null);
    },
    [c],
  );
  await settle();
  check((await els()).length === 6, 'Escenari de proves: 3 carpes, escenari, vall i zona');
  await shot('m-1-start');

  // ---------- eina «Selecciona»: tocar afegeix i treu ----------
  await page.click('[data-testid=tool-select]');
  check((await page.locator('.toast').textContent()).includes('arrossega'), 'Amb l\'eina activa surt l\'ajuda');
  await tapWorld(c.x - 12, c.y - 6);
  check((await ids()).join() === 'c1', 'Un toc selecciona un element');
  check((await page.locator('[data-testid=ctxbar]').count()) === 1, 'Amb un de sol surt la barra d\'edició normal');
  await tapWorld(c.x - 2, c.y - 3);
  await settle();
  check((await ids()).sort().join() === 'c1,c2', 'El segon toc l\'afegeix');
  check((await page.locator('[data-testid=multibar]').count()) === 1 && (await page.locator('[data-testid=ctxbar]').count()) === 0, 'Amb dos surt la barra de selecció múltiple');
  check((await page.textContent('[data-testid=multi-count]')).startsWith('2'), 'Diu «2 seleccionats»', await page.textContent('[data-testid=multi-count]'));
  await tapWorld(c.x - 2, c.y - 3);
  await settle();
  check((await ids()).join() === 'c1', 'Tocar-lo un altre cop el treu');

  // ---------- recuadre ----------
  await clearSel();
  await dragWorld({ x: c.x - 20, y: c.y - 11 }, { x: c.x + 20, y: c.y + 1 }); // envolta les 3 carpes
  await settle();
  const marq = (await ids()).sort().join();
  check(marq === 'c1,c2,c3', 'Arrossegar sobre el buit marca un recuadre', marq);
  check(!(await ids()).includes('vall') && !(await ids()).includes('esc'), 'El recuadre no s\'emporta la vall que passa lluny ni l\'escenari');
  await shot('m-2-marquee');
  // un recuadre que només travessa la vall la selecciona (és fina però el recuadre la talla)
  await clearSel();
  await dragWorld({ x: c.x - 4, y: c.y - 22 }, { x: c.x + 4, y: c.y - 14 });
  await settle();
  check((await ids()).join() === 'vall', 'Un recuadre que travessa la vall la selecciona', (await ids()).join());

  // ---------- moure junts ----------
  await clearSel();
  await dragWorld({ x: c.x - 20, y: c.y - 11 }, { x: c.x + 20, y: c.y + 1 });
  await settle();
  const before = await els();
  await dragWorld({ x: c.x - 2, y: c.y - 3 }, { x: c.x + 3, y: c.y + 5 }); // arrossega C2
  await settle();
  const after = await els();
  const d = (l) => ({ dx: byLabel(after, l).x - byLabel(before, l).x, dy: byLabel(after, l).y - byLabel(before, l).y });
  const d1 = d('C1');
  const d2 = d('C2');
  const d3 = d('C3');
  check(Math.abs(d2.dx) > 2 && Math.abs(d2.dy) > 2, 'Arrossegar una carpa seleccionada la mou', `${d2.dx.toFixed(2)}, ${d2.dy.toFixed(2)}`);
  check(near(d1.dx, d2.dx, 0.05) && near(d1.dy, d2.dy, 0.05) && near(d3.dx, d2.dx, 0.05) && near(d3.dy, d2.dy, 0.05), 'Les tres es mouen exactament igual (la disposició no canvia)');
  check(near(byLabel(after, 'ESC').x, byLabel(before, 'ESC').x) && near(byLabel(after, 'ESC').y, byLabel(before, 'ESC').y), 'L\'escenari no seleccionat no es mou');
  check((await ids()).length === 3, 'Després de moure, segueixen seleccionades');

  // un sol desat per a tot el moviment: desfer ho retorna tot d'un cop
  await page.click('[data-testid=btn-undo]');
  await settle();
  const undone = await els();
  check(['C1', 'C2', 'C3'].every((l) => near(byLabel(undone, l).x, byLabel(before, l).x, 0.01) && near(byLabel(undone, l).y, byLabel(before, l).y, 0.01)), 'Un sol «Desfés» retorna les tres a lloc');
  await page.click('[data-testid=btn-redo]');
  await settle();

  // ---------- alinear i repartir ----------
  await clearSel();
  await dragWorld({ x: c.x - 20, y: c.y - 11 }, { x: c.x + 24, y: c.y + 4 });
  await settle();
  // després de moure-les, tornem a posar-les en desordre conegut
  await page.evaluate(
    ([c]) => {
      const v = window.__planView;
      const e = v.getElements().map((x) => ({ ...x }));
      const set = (l, x, y) => Object.assign(e.find((q) => q.label === l), { x: c.x + x, y: c.y + y });
      set('C1', -12, -8);
      set('C2', -3, -2);
      set('C3', 14, -5);
      v.setElements(e);
      v.addElements([]); // desa (commit) aquest estat perquè «Desfés» hi torni de debò
    },
    [c],
  );
  await settle();
  await page.evaluate(() => window.__planView.selectMany?.(['c1', 'c2', 'c3']));
  await page.click('[data-testid=tool-select]'); // sortim de l'eina; la selecció es manté
  await tapWorld(c.x - 12, c.y - 8); // tocar-ne una la deixaria sola…
  await page.keyboard.down('Shift'); // …Maj + toc afegeix (ratolí amb teclat)
  await tapWorld(c.x - 3, c.y - 2);
  await tapWorld(c.x + 14, c.y - 5);
  await page.keyboard.up('Shift');
  await settle();
  check((await ids()).sort().join() === 'c1,c2,c3', 'Maj + toc també afegeix a la selecció');
  await page.click('[data-testid=m-arrange]');
  await page.click('[data-testid=m-align-top]');
  await settle();
  let e = await els();
  check(near(byLabel(e, 'C1').y, byLabel(e, 'C2').y) && near(byLabel(e, 'C2').y, byLabel(e, 'C3').y), 'Alinea a dalt: les tres a la mateixa alçada', [byLabel(e, 'C1').y, byLabel(e, 'C2').y, byLabel(e, 'C3').y].map((v) => v.toFixed(2)).join(' '));
  check(near(byLabel(e, 'C1').x, c.x - 12) && near(byLabel(e, 'C3').x, c.x + 14), 'Alinear no desplaça en l\'altre eix');
  await page.click('[data-testid=m-dist-h]');
  await settle();
  e = await els();
  const gx1 = byLabel(e, 'C2').x - byLabel(e, 'C1').x;
  const gx2 = byLabel(e, 'C3').x - byLabel(e, 'C2').x;
  check(near(gx1, gx2, 0.01), 'Reparteix horitzontalment: separacions iguals', `${gx1.toFixed(2)} i ${gx2.toFixed(2)}`);
  check(near(byLabel(e, 'C1').x, c.x - 12) && near(byLabel(e, 'C3').x, c.x + 14), 'Les carpes dels extrems no es mouen');
  await page.click('[data-testid=btn-undo]');
  await settle();
  await page.click('[data-testid=btn-undo]');
  await settle();
  e = await els();
  check(near(byLabel(e, 'C2').y, c.y - 2) && near(byLabel(e, 'C1').y, c.y - 8), 'Cada acció és un sol pas de «Desfés»');
  await page.click('[data-testid=btn-redo]');
  await page.click('[data-testid=btn-redo]');
  await settle();

  // ---------- agrupar ----------
  await clearSel();
  // tornem a seleccionar les 3 carpes amb el recuadre
  await page.click('[data-testid=tool-select]');
  await dragWorld({ x: c.x - 20, y: c.y - 13 }, { x: c.x + 20, y: c.y + 4 });
  await settle();
  check((await ids()).sort().join() === 'c1,c2,c3', 'Tornem a tenir les 3 carpes seleccionades');
  await page.click('[data-testid=m-group]');
  await settle();
  e = await els();
  const g = byLabel(e, 'C1').group;
  check(!!g && e.filter((x) => x.group === g).length === 3 && !byLabel(e, 'ESC').group, 'Agrupa: les 3 comparteixen grup i l\'escenari no', g);
  check((await page.locator('[data-testid=m-group]').count()) === 0 && (await page.locator('[data-testid=m-ungroup]').count()) === 1, 'Un grup ja sencer ofereix «Desagrupa», no «Agrupa»');

  // en mode normal, tocar-ne una selecciona tot el grup
  await page.click('[data-testid=tool-select]'); // torna a «mou»
  await clearSel();
  await tapWorld(byLabel(e, 'C1').x, byLabel(e, 'C1').y);
  await settle();
  check((await ids()).sort().join() === 'c1,c2,c3', 'Tocar un membre del grup selecciona tot el grup', (await ids()).join());
  // tocar-la un altre cop la deixa sola; la barra ofereix tornar al grup
  await tapWorld(byLabel(e, 'C1').x, byLabel(e, 'C1').y);
  await settle();
  check((await ids()).join() === 'c1', 'Tocar un membre ja seleccionat l\'aïlla per editar-lo');
  check((await page.locator('[data-testid=btn-selgroup]').count()) === 1, 'La barra d\'edició mostra el botó del grup');
  await page.fill('[data-testid=f-w]', '4');
  await page.keyboard.press('Enter');
  await settle();
  e = await els();
  check(byLabel(e, 'C1').w === 4 && byLabel(e, 'C1').group === g, 'Es pot editar un membre sense treure\'l del grup');
  await page.click('[data-testid=btn-selgroup]');
  await settle();
  check((await ids()).length === 3, 'El botó del grup torna a seleccionar-lo sencer');

  // moure el grup
  const beforeG = await els();
  const c2now = byLabel(beforeG, 'C2');
  await dragWorld({ x: c2now.x, y: c2now.y }, { x: c2now.x + 4, y: c2now.y + 6 });
  await settle();
  const afterG = await els();
  const mv = ['C1', 'C2', 'C3'].map((l) => ({ dx: byLabel(afterG, l).x - byLabel(beforeG, l).x, dy: byLabel(afterG, l).y - byLabel(beforeG, l).y }));
  check(mv.every((m) => near(m.dx, mv[0].dx, 0.05) && near(m.dy, mv[0].dy, 0.05)) && Math.abs(mv[0].dx) > 1, 'El grup es mou sencer', `${mv[0].dx.toFixed(2)}, ${mv[0].dy.toFixed(2)}`);

  // ---------- girar el grup ----------
  const pre = await els();
  const boxCentre = (list) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of list) {
      const a = (q.rot * Math.PI) / 180;
      const hw = Math.abs((q.w / 2) * Math.cos(a)) + Math.abs((q.h / 2) * Math.sin(a));
      const hh = Math.abs((q.w / 2) * Math.sin(a)) + Math.abs((q.h / 2) * Math.cos(a));
      x0 = Math.min(x0, q.x - hw); x1 = Math.max(x1, q.x + hw); y0 = Math.min(y0, q.y - hh); y1 = Math.max(y1, q.y + hh);
    }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  };
  const grpOf = (list) => list.filter((x) => ['C1', 'C2', 'C3'].includes(x.label));
  const ctr = boxCentre(grpOf(pre));
  const rot = await page.evaluate(() => window.__planView.anchorPos('rotater'));
  check(!!rot, 'La selecció múltiple té nansa de gir');
  check((await page.evaluate(() => window.__planView.anchorPos('bottom-right'))) === null, 'I no té ancoratges per canviar la mida (deformaria mides reals)');
  const cs = await scr(ctr.x, ctr.y);
  // gir d'uns 90°: de dalt cap a la dreta del centre
  const rr = Math.hypot(rot.x - cs.x, rot.y - cs.y);
  await page.mouse.move(rect.x + rot.x, rect.y + rot.y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    const a = -Math.PI / 2 + (i / 14) * (Math.PI / 2);
    await page.mouse.move(rect.x + cs.x + rr * Math.cos(a), rect.y + cs.y + rr * Math.sin(a));
  }
  await page.mouse.up();
  await settle();
  const post = await els();
  const grp = ['C1', 'C2', 'C3'];
  const rots = grp.map((l) => byLabel(post, l).rot);
  check(rots.every((r) => near(r, rots[0], 0.5)) && Math.abs(rots[0]) > 45, 'Les tres giren el mateix angle', rots.join(', '));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const pd = (l1, l2) => dist(byLabel(pre, l1), byLabel(pre, l2));
  const qd = (l1, l2) => dist(byLabel(post, l1), byLabel(post, l2));
  check(near(pd('C1', 'C2'), qd('C1', 'C2'), 0.05) && near(pd('C2', 'C3'), qd('C2', 'C3'), 0.05) && near(pd('C1', 'C3'), qd('C1', 'C3'), 0.05), 'Girar conserva les distàncies entre elles (gira com un bloc)');
  const ctr2 = boxCentre(grpOf(post));
  check(near(ctr.x, ctr2.x, 0.15) && near(ctr.y, ctr2.y, 0.15), 'Girar és al voltant del centre de la caixa del grup', `${ctr.x.toFixed(2)},${ctr.y.toFixed(2)} → ${ctr2.x.toFixed(2)},${ctr2.y.toFixed(2)}`);
  check(grp.every((l) => near(byLabel(post, l).w, byLabel(pre, l).w, 0.001)), 'Girar no canvia les mides');
  await shot('m-3-rotated');
  await page.click('[data-testid=btn-undo]');
  await settle();
  const back = await els();
  check(grp.every((l) => near(byLabel(back, l).x, byLabel(pre, l).x, 0.01) && near(byLabel(back, l).rot, byLabel(pre, l).rot, 0.01)), 'Un sol «Desfés» desgira tot el grup');
  await tapWorld(byLabel(back, 'C1').x, byLabel(back, 'C1').y); // desfer neteja la selecció
  await settle();
  check((await ids()).length === 3, 'Tocar un membre torna a triar el grup');

  // ---------- duplicar el grup ----------
  const n0 = (await els()).length;
  await page.click('[data-testid=m-dup]');
  await settle();
  e = await els();
  check(e.length === n0 + 3, 'Duplicar afegeix 3 còpies', `${n0} → ${e.length}`);
  const groups = new Set(e.filter((x) => x.group).map((x) => x.group));
  check(groups.size === 2, 'La còpia és un grup nou (no el mateix)', `${groups.size} grups`);
  check((await ids()).length === 3 && (await ids()).every((id) => !['c1', 'c2', 'c3'].includes(id)), 'Queden seleccionades les còpies');

  // ---------- esborrar ----------
  await page.click('[data-testid=m-del]');
  await settle();
  e = await els();
  check(e.length === n0 && !(await page.locator('[data-testid=multibar]').count()), 'Esborrar treu tota la selecció i amaga la barra');
  await page.click('[data-testid=btn-undo]');
  await settle();
  check((await els()).length === n0 + 3, 'I es pot desfer d\'un sol cop');
  await page.click('[data-testid=btn-redo]');
  await settle();

  // ---------- desagrupar ----------
  await clearSel();
  e = await els();
  await tapWorld(byLabel(e, 'C2').x, byLabel(e, 'C2').y);
  await settle();
  check((await ids()).length === 3, 'Tornem a tenir el grup seleccionat');
  await page.click('[data-testid=m-ungroup]');
  await settle();
  e = await els();
  check(e.every((x) => !x.group), 'Desagrupa: ja no hi ha cap grup');
  await clearSel();
  await tapWorld(byLabel(e, 'C2').x, byLabel(e, 'C2').y);
  await settle();
  check((await ids()).join() === 'c2', 'Ara un toc selecciona només una carpa');

  // ---------- selecciona-ho tot / mateix tipus, i línies i zones dins la selecció ----------
  await clearSel();
  await page.keyboard.press('Control+a');
  await settle();
  check((await ids()).length === (await els()).length, 'Ctrl + A selecciona tot', `${(await ids()).length}`);
  const preAll = await els();
  await dragWorld({ x: c.x + 24, y: c.y - 22 }, { x: c.x + 24, y: c.y - 22 }); // clic buit: res
  await page.evaluate(() => window.__planView.selectMany(['c1', 'c2', 'c3', 'vall', 'zona', 'esc']));
  await settle();
  const ctr3 = await page.evaluate(() => {
    const e = window.__planView.getElements();
    const v = e.find((x) => x.id === 'vall').points;
    return { len: Math.hypot(v[2] - v[0], v[3] - v[1]) };
  });
  const rot3 = await page.evaluate(() => window.__planView.anchorPos('rotater'));
  const mid = await page.evaluate(() => {
    const e = window.__planView.getElements();
    const b = (x) => x.points ? { x: x.points.filter((_, i) => i % 2 === 0), y: x.points.filter((_, i) => i % 2 === 1) } : { x: [x.x], y: [x.y] };
    const xs = e.flatMap((x) => b(x).x);
    const ys = e.flatMap((x) => b(x).y);
    return window.__planView.worldToScreen((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  });
  const r3 = Math.hypot(rot3.x - mid.x, rot3.y - mid.y);
  await page.mouse.move(rect.x + rot3.x, rect.y + rot3.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * (Math.PI / 4);
    await page.mouse.move(rect.x + mid.x + r3 * Math.cos(a), rect.y + mid.y + r3 * Math.sin(a));
  }
  await page.mouse.up();
  await settle();
  const rotated = await els();
  const vall = rotated.find((x) => x.id === 'vall').points;
  const len2 = Math.hypot(vall[2] - vall[0], vall[3] - vall[1]);
  check(near(len2, ctr3.len, 0.05), 'Girar una selecció amb vall i zona conserva la longitud de la vall', `${ctr3.len.toFixed(2)} → ${len2.toFixed(2)}`);
  check(vall[1] !== vall[3], 'I la vall ha girat de debò (ja no és horitzontal)');
  const zone = rotated.find((x) => x.id === 'zona').points;
  const side0 = Math.hypot(preAll.find((x) => x.id === 'zona').points[2] - preAll.find((x) => x.id === 'zona').points[0], preAll.find((x) => x.id === 'zona').points[3] - preAll.find((x) => x.id === 'zona').points[1]);
  const side1 = Math.hypot(zone[2] - zone[0], zone[3] - zone[1]);
  check(near(side0, side1, 0.05), 'La zona també gira sense deformar-se', `${side0.toFixed(2)} → ${side1.toFixed(2)}`);
  await shot('m-4-all-rotated');
  await page.click('[data-testid=btn-undo]');
  await settle();

  // ---------- «mateix tipus» ----------
  await clearSel();
  await page.click('[data-testid=tool-select]');
  await tapWorld(byLabel(await els(), 'C1').x, byLabel(await els(), 'C1').y);
  await tapWorld(byLabel(await els(), 'ESC').x, byLabel(await els(), 'ESC').y);
  await settle();
  await page.click('[data-testid=m-same]');
  await settle();
  const sameIds = (await ids()).sort().join();
  check(sameIds === 'c1,c2,c3,esc', 'Mateix tipus: totes les carpes i els escenaris', sameIds);

  // ---------- persistència ----------
  await page.click('[data-testid=m-group]');
  await settle();
  const gBefore = (await els()).find((x) => x.id === 'c1').group;
  await page.reload();
  await page.waitForFunction(() => window.__planView && window.__planView.getElements().length > 0);
  const reloaded = await els();
  check(!!gBefore && reloaded.filter((x) => x.group === gBefore).length === 4, 'Els grups sobreviuen a recarregar de seguida', `${reloaded.filter((x) => x.group === gBefore).length} membres`);
} catch (err) {
  check(false, 'Excepció: ' + err.message.split('\n')[0]);
  await shot('m-error').catch(() => {});
}
await context.close();
await finish();
