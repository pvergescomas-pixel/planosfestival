/**
 * Escriptor mínim de PDF: una sola pàgina amb una imatge JPEG a pàgina completa.
 * Sense dependències (no cal cap llibreria externa): el full ja ve dibuixat en un canvas.
 */

const enc = new TextEncoder();

/** Text PDF segur: UTF-16BE amb BOM en hexadecimal (accents inclosos, sense caràcters d'escapada). */
export function pdfText(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

const mmToPt = (mm: number) => Math.round(((mm * 72) / 25.4) * 100) / 100;

export interface PdfInput {
  /** bytes d'un fitxer JPEG vàlid */
  jpeg: Uint8Array;
  /** píxels de la imatge */
  imgW: number;
  imgH: number;
  /** mida de la pàgina en mm */
  pageWmm: number;
  pageHmm: number;
  title: string;
}

/** JPEG baseline/progressiu en escala de grisos o RGB: el que escriu `canvas.toBlob('image/jpeg')`. */
export function jpegInfo(b: Uint8Array): { w: number; h: number; comps: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}

export function makePdf(inp: PdfInput): Uint8Array {
  const info = jpegInfo(inp.jpeg);
  if (!info) throw new Error('JPEG no vàlid');
  const cs = info.comps === 1 ? '/DeviceGray' : '/DeviceRGB';
  const pw = mmToPt(inp.pageWmm);
  const ph = mmToPt(inp.pageHmm);
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    pos += b.length;
  };
  const text = (s: string) => push(enc.encode(s));
  const obj = (n: number, body: () => void) => {
    offsets[n] = pos;
    text(`${n} 0 obj\n`);
    body();
    text('\nendobj\n');
  };

  // capçalera + marca de fitxer binari
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, () => text('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => text('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(3, () =>
    text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 5 0 R >>`),
  );
  obj(4, () => {
    text(`<< /Type /XObject /Subtype /Image /Width ${info.w} /Height ${info.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${inp.jpeg.length} >>\nstream\n`);
    push(inp.jpeg);
    text('\nendstream');
  });
  obj(5, () => text(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  obj(6, () => text(`<< /Title ${pdfText(inp.title)} /Creator ${pdfText('Plànol Festival')} >>`));

  const xref = pos;
  let x = `xref\n0 7\n0000000000 65535 f \n`;
  for (let n = 1; n <= 6; n++) x += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  text(x);

  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
