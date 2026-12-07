import { useEffect, useState } from 'preact/hooks';
import { Home } from './screens/Home';
import { Capture } from './screens/Capture';
import { Editor } from './screens/Editor';

type Route = { name: 'home' } | { name: 'capture' } | { name: 'plan'; id: string };

function parse(): Route {
  const h = location.hash.slice(1);
  if (h === '/nou') return { name: 'capture' };
  const m = h.match(/^\/p\/([\w-]+)$/);
  if (m) return { name: 'plan', id: m[1] };
  return { name: 'home' };
}

/** Navegació per hash: el botó "enrere" d'Android funciona sense feina extra. */
export function App() {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const f = () => setRoute(parse());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  const go = (hash: string) => (location.hash = hash);

  switch (route.name) {
    case 'capture':
      return <Capture onCancel={() => history.back()} onDone={(id) => location.replace(`#/p/${id}`)} />;
    case 'plan':
      return <Editor key={route.id} id={route.id} onBack={() => go('#/')} />;
    default:
      return <Home onNew={() => go('#/nou')} onOpen={(id) => go(`#/p/${id}`)} />;
  }
}
