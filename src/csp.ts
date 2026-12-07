// Content-Security-Policy de l'app. Es posa com a <meta> en construir (vite.config.ts) perquè GitHub Pages
// no deixa posar capçaleres. Només es pot parlar amb l'ICGC (mapes) i Nominatim (cerca de llocs).
// `src/security.test.ts` comprova que cada servidor extern que fa servir el codi hi és.

export const CSP_HOSTS = {
  images: ['https://geoserveis.icgc.cat'],
  connect: ['https://geoserveis.icgc.cat', 'https://nominatim.openstreetmap.org'],
};

export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  `img-src 'self' data: blob: ${CSP_HOSTS.images.join(' ')}`,
  `connect-src 'self' ${CSP_HOSTS.connect.join(' ')}`,
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');
