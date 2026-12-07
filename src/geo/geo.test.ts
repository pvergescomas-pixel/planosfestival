import { describe, expect, it } from 'vitest';
import { distance, groundMetersPerCssPixel, gridConvergenceDeg, lonLatToUtm, utmToLonLat } from './crs';
import { MAX_IMAGE_PX, NATIVE_PX_SIZE, planCapture, wmsUrl } from './capture';

describe('crs', () => {
  it('el meridià central (3°E) cau a est = 500000 m', () => {
    const [e] = lonLatToUtm(3, 41.4);
    expect(e).toBeCloseTo(500000, 3);
  });

  it('Parc de la Ciutadella ≈ (431986, 4582160) UTM 31N', () => {
    const [e, n] = lonLatToUtm(2.1865, 41.3881);
    expect(Math.abs(e - 431986)).toBeLessThan(1);
    expect(Math.abs(n - 4582160)).toBeLessThan(1);
  });

  it('anada i tornada lon/lat ↔ UTM', () => {
    const [e, n] = lonLatToUtm(1.8234, 41.7211);
    const [lon, lat] = utmToLonLat(e, n);
    expect(lon).toBeCloseTo(1.8234, 8);
    expect(lat).toBeCloseTo(41.7211, 8);
  });

  it('1 grau de longitud a 41,4°N són ≈ 83,5 km sobre la graella', () => {
    const [e1] = lonLatToUtm(2, 41.4);
    const [e2] = lonLatToUtm(3, 41.4);
    // 111,32 km · cos(41,4°) = 83,6 km
    expect(Math.abs(e2 - e1)).toBeGreaterThan(83000);
    expect(Math.abs(e2 - e1)).toBeLessThan(84200);
  });

  it('convergència: 0 al meridià central, negativa a l\'oest, positiva a l\'est', () => {
    expect(gridConvergenceDeg(3, 41.4)).toBeCloseTo(0, 10);
    expect(gridConvergenceDeg(2.17, 41.39)).toBeLessThan(0);
    expect(gridConvergenceDeg(2.17, 41.39)).toBeGreaterThan(-1);
    expect(gridConvergenceDeg(3.2, 41.9)).toBeGreaterThan(0);
  });

  it('Mercator: a Barcelona un píxel CSS de zoom 17 són ≈ 0,89 m de terreny', () => {
    expect(groundMetersPerCssPixel(17, 41.39)).toBeCloseTo(0.894, 2);
    // a l'equador, sense correcció per latitud
    expect(groundMetersPerCssPixel(0, 0)).toBeCloseTo(156543.03392804, 4);
  });

  it('distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('planCapture', () => {
  const center: [number, number] = [431986, 4582160];

  it('un parc de 400×300 m es captura a resolució nativa (25 cm/píxel)', () => {
    const p = planCapture(center, 400, 300);
    expect(p.pxSize).toBe(NATIVE_PX_SIZE);
    expect(p.w).toBe(1600);
    expect(p.h).toBe(1200);
    expect(p.reduced).toBe(false);
    expect(p.tooBig).toBe(false);
  });

  it('la bbox fa exactament w·pxSize × h·pxSize metres i està centrada', () => {
    for (const [wm, hm] of [
      [400, 300],
      [123.456, 87.654],
      [999, 20],
      [1500, 900],
    ]) {
      const p = planCapture(center, wm, hm);
      const bw = p.bbox.maxE - p.bbox.minE;
      const bh = p.bbox.maxN - p.bbox.minN;
      expect(bw).toBeCloseTo(p.w * p.pxSize, 2);
      expect(bh).toBeCloseTo(p.h * p.pxSize, 2);
      expect((p.bbox.minE + p.bbox.maxE) / 2).toBeCloseTo(center[0], 2);
      expect((p.bbox.minN + p.bbox.maxN) / 2).toBeCloseTo(center[1], 2);
      // l'àrea demanada i la capturada difereixen com a molt mig píxel
      expect(Math.abs(p.widthM - wm)).toBeLessThanOrEqual(p.pxSize / 2 + 1e-6);
    }
  });

  it('mai passa de 4096 px i baixa la resolució en àrees grans', () => {
    const p = planCapture(center, 1800, 1200);
    expect(p.w).toBeLessThanOrEqual(MAX_IMAGE_PX);
    expect(p.h).toBeLessThanOrEqual(MAX_IMAGE_PX);
    expect(p.reduced).toBe(true);
    expect(p.pxSize).toBeGreaterThan(NATIVE_PX_SIZE);
  });

  it('una àrea d\'1,05 km baixa només a ~26 cm/píxel i no es marca com a reduïda', () => {
    const p = planCapture(center, 1050, 600);
    expect(p.pxSize).toBeGreaterThan(NATIVE_PX_SIZE);
    expect(p.pxSize).toBeLessThan(0.27);
    expect(p.reduced).toBe(false);
  });

  it('refusa àrees de més de 2 km', () => {
    expect(planCapture(center, 2500, 100).tooBig).toBe(true);
    expect(planCapture(center, 2000, 100).tooBig).toBe(false);
  });

  it('la URL del WMS porta CRS UTM, bbox est/nord i mida exacta', () => {
    const p = planCapture(center, 400, 300);
    const u = new URL(wmsUrl(p));
    expect(u.searchParams.get('CRS')).toBe('EPSG:25831');
    expect(u.searchParams.get('VERSION')).toBe('1.3.0');
    expect(u.searchParams.get('WIDTH')).toBe('1600');
    expect(u.searchParams.get('HEIGHT')).toBe('1200');
    expect(u.searchParams.get('BBOX')).toBe('431786.000,4582010.000,432186.000,4582310.000');
  });
});
