// Prova extrem a extrem de la Fase 4 (exportació a PDF / PNG). Ús: npm run build && node e2e/phase4.mjs
import { readFileSync } from 'node:fs';
import { SHOTS, captureCiutadella, start } from './helpers.mjs';

const { context, page, check, finish } = await start();
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const els = () => page.evaluate(() => window.__planView.getElements());
let rect;
const scr = (x, y) => page.evaluate(([x, y]) => window.__planView.worldToScreen(x, y), [x, y]);

async function addAt(c, dx, dy, text) {
  await page.click('[data-testid=fab-add]');
  await page.waitForSelector('[data-testid=pickbar]');
  const s = await scr(c.x + dx, c.y + dy);
  await page.mouse.click(rect.x + s.x, rect.y + s.y);
  await page.waitForSelector('[data-testid=add-input]');
  await page.fill('[data-testid=add-input]', text);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ctxbar]');
  await page.evaluate(() => window.__planView.select(null));
}
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const pdfFacts = (buf) => {
  const s = buf.toString('latin1');
  return { head: s.slice(0, 8), tail: s.trimEnd().endsWith('%%EOF'), box: /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(s)?.slice(1).map(Number), dct: s.includes('/DCTDecode'), js: /\/JS|\/JavaScript|\/OpenAction|\/Launch|\/URI/.test(s) };
};
const decodeTitle = (buf) => {
  const m = /\/Title <FEFF([0-9A-F]+)>/.exec(buf.toString('latin1'));
  return m ? String.fromCharCode(...(m[1].match(/.{4}/g) ?? []).map((h) => parseInt(h, 16))) : null;
};

try {
  await captureCiutadella(page);
  rect = await page.locator('[data-testid=stage]').boundingBox();
  const c = await page.evaluate(() => window.__planView.centerWorld());

  // ---------- pla buit ----------
  await page.click('[data-testid=tool-export]');
  await page.waitForSelector('[data-testid=ex-preview]', { timeout: 30000 });
  check(true, 'Exportar un plànol buit mostra la vista prèvia');
  check((await page.locator('[data-testid=ex-area-fit]').count()) === 0, 'Sense elements no s\'ofereix «ajustada als elements»');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid=export]', { state: 'detached' });
  check(true, 'Escape tanca el diàleg');

  // ---------- amb elements ----------
  await addAt(c, -12, -6, 'escenari 8x6');
  await addAt(c, 6, -6, 'carpa 3x3');
  await addAt(c, 12, 4, 'wc');
  await addAt(c, -4, 10, 'barra 6x2');
  const before = await els();
  check(before.length >= 4, 'Quatre elements col·locats', `${before.length}`);

  await page.click('[data-testid=tool-export]');
  await page.waitForSelector('[data-testid=ex-preview]', { timeout: 30000 });
  await page.waitForTimeout(400);
  const scale = Number(await page.getAttribute('[data-testid=ex-preview]', 'data-scale'));
  const NICE_SCALES = [50, 100, 150, 200, 250, 300, 400, 500, 600, 750, 800, 1000, 1200, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000];
  check(NICE_SCALES.includes(scale), 'L\'escala és rodona', `1:${scale}`);
  check(/1:\d+/.test(await page.textContent('[data-testid=ex-scale]')), 'Es mostra «Escala 1:N» i que s\'imprimeixi al 100 %');
  await shot('p4-1-dialog');

  // Suprimir amb el diàleg obert no ha d'esborrar res del plànol
  await page.keyboard.press('Delete');
  check((await els()).length === before.length, 'Amb el diàleg obert, Suprimir no toca el plànol');

  // PDF A3
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('[data-testid=ex-save]')]);
  const pdfPath = `${SHOTS}/p4-export.pdf`;
  await dl.saveAs(pdfPath);
  const pdf = readFileSync(pdfPath);
  const f = pdfFacts(pdf);
  check(/^parc-de-la-ciutadella-A3\.pdf$/.test(dl.suggestedFilename()), 'Nom de fitxer net', dl.suggestedFilename());
  check(f.head === '%PDF-1.4' && f.tail && f.dct, 'El PDF té capçalera, final i imatge');
  check(f.box && Math.abs(f.box[0] - 1190.55) < 0.1 && Math.abs(f.box[1] - 841.89) < 0.1, 'El PDF és de mida A3', String(f.box));
  check(!f.js, 'El PDF no porta JavaScript, enllaços ni accions');
  check(decodeTitle(pdf) === 'Parc de la Ciutadella', 'El títol del PDF és el nom del plànol', decodeTitle(pdf));
  check(pdf.length > 100_000, 'El PDF no és buit', `${Math.round(pdf.length / 1024)} KB`);

  // PNG A4 vertical, amb quadrícula i tot el mapa
  await page.click('[data-testid=ex-paper-A4]');
  await page.click('[data-testid=ex-orient-portrait]');
  await page.click('[data-testid=ex-area-all]');
  await page.click('[data-testid=ex-format-png]');
  await page.check('[data-testid=ex-grid]');
  await page.waitForTimeout(900);
  const scaleAll = Number(await page.getAttribute('[data-testid=ex-preview]', 'data-scale'));
  check(scaleAll >= scale, 'Tot el mapa necessita una escala igual o més petita', `1:${scaleAll} vs 1:${scale}`);
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('[data-testid=ex-save]')]);
  const pngPath = `${SHOTS}/p4-export.png`;
  await dl2.saveAs(pngPath);
  const png = readFileSync(pngPath);
  const sz = pngSize(png);
  check(png.subarray(1, 4).toString() === 'PNG', 'El PNG és un PNG de debò');
  check(sz.w === 1654 && sz.h === 2339, 'A4 vertical a 200 ppp = 1654 × 2339', `${sz.w}×${sz.h}`);
  check(sz.h > sz.w, 'És vertical');

  // després d'exportar el plànol segueix igual
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid=export]', { state: 'detached' });
  const after = await els();
  check(JSON.stringify(after) === JSON.stringify(before), 'Exportar no canvia ni un element del plànol');
  check(!(await page.locator('[data-testid=ctxbar]').count()), 'No queda cap element seleccionat ni barra d\'edició');

  // ---------- tauleta en vertical (800 × 1280) ----------
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => { const b = document.querySelector('header.bar'); return b.scrollWidth - b.clientWidth; });
  check(overflow <= 1, 'La barra superior cap en una tauleta vertical (800 px)', `sobren ${overflow} px`);
  await page.click('[data-testid=tool-export]');
  await page.waitForSelector('[data-testid=ex-preview]', { timeout: 30000 });
  await page.waitForTimeout(500);
  const sb = await page.locator('[data-testid=ex-save]').boundingBox();
  check(!!sb && sb.y >= 0 && sb.y + sb.height <= 1280 && sb.x >= 0 && sb.x + sb.width <= 800, 'El botó «Desa» és visible sense desplaçar-se', sb ? `y=${Math.round(sb.y)}` : 'no');
  await shot('p4-2-portrait');
  await page.keyboard.press('Escape');
} catch (e) {
  check(false, 'Excepció: ' + e.message.split('\n')[0]);
  await shot('p4-error').catch(() => {});
}
await context.close();
await finish();
