// Manté la pantalla encesa mentre es treballa al camp (si el navegador ho permet).
export interface KeepAwake {
  on(): void;
  off(): void;
}

export function createKeepAwake(): KeepAwake {
  let want = false;
  let sentinel: { release(): Promise<void> } | null = null;

  async function acquire() {
    if (!want || sentinel || document.visibilityState !== 'visible') return;
    try {
      const s = await navigator.wakeLock?.request('screen');
      if (!s) return;
      if (!want) return void s.release().catch(() => {});
      sentinel = s;
      s.addEventListener('release', () => {
        if (sentinel === s) sentinel = null;
      });
    } catch {
      /* no disponible o denegat (bateria baixa…): no és crític */
    }
  }
  // en tornar a la pestanya el navegador ha alliberat el bloqueig: es torna a demanar
  const onVisible = () => void acquire();

  return {
    on() {
      if (want) return;
      want = true;
      document.addEventListener('visibilitychange', onVisible);
      void acquire();
    },
    off() {
      want = false;
      document.removeEventListener('visibilitychange', onVisible);
      const s = sentinel;
      sentinel = null;
      void s?.release().catch(() => {});
    },
  };
}
