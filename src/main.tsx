import { render } from 'preact';
import { App } from './app';
import './styles.css';

render(<App />, document.getElementById('app')!);

// Sense connexió: el service worker serveix l'app des de la memòria cau (només en producció).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {
      /* sense service worker l'app funciona igual, només que no s'obre sense connexió */
    });
  });
}
