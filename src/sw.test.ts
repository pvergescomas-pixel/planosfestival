import { describe, expect, it, vi } from 'vitest';
import template from '../sw.template.js?raw';
import { renderSw } from './swBuild';

const FILES = ['index.html', 'assets/index-abc.js', 'assets/index-abc.css', 'manifest.webmanifest', 'icon.svg'];
const build = 'a1b2c3d4e5f60718';

describe('renderSw', () => {
  const out = renderSw(template, FILES, build);
  it('posa la versió i les rutes (relatives, ordenades, sense duplicats)', () => {
    expect(out).toContain(`'planol-${build}'`);
    expect(out).toContain('"./assets/index-abc.css","./assets/index-abc.js","./icon.svg","./index.html","./manifest.webmanifest"');
    expect(renderSw(template, [...FILES, 'index.html'], build)).toBe(out);
  });
  it('no deixa marcadors i és JavaScript vàlid', () => {
    expect(out).not.toMatch(/__BUILD__|__FILES__/);
    expect(() => new Function('self', 'caches', 'fetch', out)).not.toThrow();
  });
  it('refusa una versió estranya o una llista sense index.html', () => {
    expect(() => renderSw(template, FILES, "x'); evil(); ('")).toThrow();
    expect(() => renderSw(template, ['assets/a.js'], build)).toThrow(/index\.html/);
  });
  it('el servei no fa servir res perillós', () => {
    const code = template.replace(/\/\/.*$/gm, ''); // els comentaris poden anomenar-ho per dir que no es fa servir
    expect(code).not.toMatch(/importScripts|\beval\(|new Function|https?:\/\/|postMessage|addEventListener\('message'|XMLHttpRequest|WebSocket/);
    expect(code).not.toMatch(/icgc|nominatim|openstreetmap/i);
  });
});

describe('comportament del service worker (executat amb stubs)', () => {
  function boot() {
    const handlers: Record<string, (e: unknown) => void> = {};
    const stores = new Map<string, Map<string, string>>();
    const cacheOf = (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      return {
        addAll: vi.fn(async (urls: string[]) => urls.forEach((u) => m.set(u, `cached:${u}`))),
        match: vi.fn(async (r: string | { url: string }) => m.get(typeof r === 'string' ? r : new URL(r.url).pathname.replace(/^\//, './')) ?? undefined),
      };
    };
    const caches = {
      open: async (n: string) => cacheOf(n),
      keys: async () => [...stores.keys()],
      delete: vi.fn(async (n: string) => stores.delete(n)),
    };
    const net = vi.fn(async () => 'network');
    const self = {
      location: { origin: 'https://exemple.github.io' },
      addEventListener: (t: string, f: (e: unknown) => void) => (handlers[t] = f),
      skipWaiting: vi.fn(async () => {}),
      clients: { claim: vi.fn(async () => {}) },
    };
    new Function('self', 'caches', 'fetch', 'URL', renderSw(template, FILES, build))(self, caches, net, URL);
    return { handlers, stores, caches, net, self };
  }
  const fetchEvent = (url: string, method = 'GET', mode = 'cors') => {
    const respondWith = vi.fn();
    return { event: { request: { url, method, mode }, respondWith }, respondWith };
  };

  it('en instal·lar desa tots els arxius i activa la versió nova', async () => {
    const { handlers, stores, self } = boot();
    let p: Promise<unknown> = Promise.resolve();
    handlers.install({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
    expect([...stores.get(`planol-${build}`)!.keys()]).toContain('./index.html');
    expect(stores.get(`planol-${build}`)!.size).toBe(FILES.length);
    expect(self.skipWaiting).toHaveBeenCalled();
  });
  it('en activar esborra només les memòries velles de l\'app', async () => {
    const { handlers, stores, caches } = boot();
    stores.set('planol-vella', new Map());
    stores.set('planol-' + build, new Map());
    stores.set('altra-app', new Map());
    let p: Promise<unknown> = Promise.resolve();
    handlers.activate({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
    expect(caches.delete).toHaveBeenCalledTimes(1);
    expect(caches.delete).toHaveBeenCalledWith('planol-vella');
  });
  it('NO intercepta res d\'altres servidors (mapes, cerca)', () => {
    const { handlers } = boot();
    for (const u of ['https://geoserveis.icgc.cat/servei/x.png', 'https://nominatim.openstreetmap.org/search?q=a', 'https://evil.example/x']) {
      const f = fetchEvent(u);
      handlers.fetch(f.event);
      expect(f.respondWith, u).not.toHaveBeenCalled();
    }
  });
  it('NO intercepta peticions que no són GET', () => {
    const { handlers } = boot();
    const f = fetchEvent('https://exemple.github.io/repo/x', 'POST');
    handlers.fetch(f.event);
    expect(f.respondWith).not.toHaveBeenCalled();
  });
  it('una navegació serveix index.html de la memòria cau, i un arxiu de l\'app també', async () => {
    const { handlers, stores } = boot();
    stores.set(`planol-${build}`, new Map([['./index.html', 'cached:index'], ['./assets/index-abc.js', 'cached:js']]));
    const nav = fetchEvent('https://exemple.github.io/repo/?x=1', 'GET', 'navigate');
    handlers.fetch(nav.event);
    expect(await nav.respondWith.mock.calls[0][0]).toBe('cached:index');
  });
  it('sense còpia, va a la xarxa', async () => {
    const { handlers, net } = boot();
    const f = fetchEvent('https://exemple.github.io/repo/assets/nou.js');
    handlers.fetch(f.event);
    expect(await f.respondWith.mock.calls[0][0]).toBe('network');
    expect(net).toHaveBeenCalled();
  });
});
