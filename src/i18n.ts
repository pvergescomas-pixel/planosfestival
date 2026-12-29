import { useEffect, useState } from 'preact/hooks';

const ca = {
  appName: 'Plànol Festival',
  newPlan: 'Nou plànol',
  myPlans: 'Els meus plànols',
  empty: 'Encara no tens cap plànol. Crea’n un i captura el lloc on faràs el festival.',
  delete: 'Esborra',
  deleteAsk: 'Vols esborrar «{name}»? No es pot desfer.',
  cancel: 'Cancel·la',
  back: 'Enrere',
  plans: 'Plànols',
  searchPlaceholder: 'Cerca un parc, plaça o adreça…',
  search: 'Cerca',
  noResults: 'Cap resultat. Prova amb un altre nom o afegeix la població.',
  searchError: 'No s’ha pogut cercar. Hi ha connexió?',
  osmCredit: 'Dades de cerca © col·laboradors d’OpenStreetMap',
  myLocation: 'On sóc',
  gpsError: 'No puc obtenir la ubicació. Comprova que el GPS i el permís d’ubicació estan activats.',
  layerOrto: 'Ortofoto',
  layerTopo: 'Mapa',
  planName: 'Nom del plànol',
  capture: 'Captura el plànol',
  capturing: 'Descarregant la imatge…',
  frameHint: 'Mou i amplia el mapa fins que el marc abraci tot l’espai.',
  reduced: 'Resolució reduïda (zona gran)',
  tooBig: 'Massa gran: apropa el mapa (màx. 2 km)',
  offline: 'Cal connexió per capturar. Un cop capturat, el plànol funciona sense connexió.',
  captureError: 'No s’ha pogut capturar: {msg}',
  untitled: 'Plànol sense nom',
  measure: 'Mesurar',
  grid: 'Quadrícula',
  info: 'Detalls',
  fit: 'Ajusta',
  measureHint: 'Toca dos punts per mesurar. Arrossega’ls per ajustar.',
  loading: 'Carregant…',
  notFound: 'No s’ha trobat aquest plànol.',
  surface: 'Superfície',
  resolution: 'Resolució',
  source: 'Font',
  capturedOn: 'Capturat',
  crs: 'Sistema',
  gridNorth: 'Desviació del nord',
  close: 'Tanca',
  cmPerPx: '{n} cm per píxel',
  // ---- fase 2: editor
  add: 'Afegir',
  pickHint: 'Toca el punt del plànol on ho vols posar',
  pickCenter: 'Al centre',
  pickGps: 'On sóc',
  gpsWait: 'Buscant el GPS…',
  outsideArea: 'Aquest punt és fora de l’àrea capturada.',
  addTitle: 'Què hi poses?',
  addPlaceholder: 'Escriu: carpa 3x3 · escenari 10x8 · 4 cadires…',
  addCustom: 'Crea «{text}» (element propi)',
  addBrowse: 'O tria del catàleg',
  label: 'Nom',
  width: 'Ample',
  depth: 'Fons',
  diameter: 'Diàmetre',
  rotation: 'Gir',
  duplicate: 'Duplica',
  deleteVertex: 'Esborra punt',
  addPoints: 'Afegeix punts',
  length: 'Longitud',
  perimeter: 'Perímetre',
  undo: 'Desfés',
  redo: 'Refés',
  snap: 'Imant',
  summary: 'Resum',
  summaryEmpty: 'Encara no hi ha cap element.',
  // ---- fase 4: exportació
  export: 'Exporta',
  exportTitle: 'Exporta el plànol',
  legend: 'Llegenda',
  exPaper: 'Paper',
  exOrient: 'Orientació',
  exAuto: 'Automàtica',
  exLandscape: 'Apaïsat',
  exPortrait: 'Vertical',
  exArea: 'Zona',
  exAreaAll: 'Tot el mapa',
  exAreaFit: 'Ajustada als elements',
  exFormat: 'Format',
  exSave: 'Desa',
  exShare: 'Comparteix',
  exMaking: 'Preparant el full…',
  exMakingFile: 'Creant el fitxer…',
  exError: 'No s’ha pogut crear el fitxer: {msg}',
  exScale: 'Escala 1:{n}',
  exScaleNote: 'impresa a {paper} al 100 %',
  exDate: 'exportat el {date}',
  exHint: 'Imprimeix-la al 100 % (sense «ajusta a la pàgina») perquè l’escala sigui la real.',
  // ---- selecció múltiple i grups
  select: 'Selecciona',
  selectHint: 'Toca elements per afegir-los o treure’ls, o arrossega sobre el buit per marcar-ne uns quants. Amb dos dits mous el mapa.',
  nSelected: '{n} seleccionats',
  selAll: 'Tots',
  selSame: 'Mateix tipus',
  arrange: 'Ordena',
  alignLeft: 'Alinea a l’esquerra',
  alignHCenter: 'Centra horitzontalment',
  alignRight: 'Alinea a la dreta',
  alignTop: 'Alinea a dalt',
  alignVMiddle: 'Centra verticalment',
  alignBottom: 'Alinea a baix',
  distH: 'Reparteix horitzontalment (mínim 3)',
  distV: 'Reparteix verticalment (mínim 3)',
  group: 'Agrupa',
  ungroup: 'Desagrupa',
  selectGroup: 'Selecciona el grup ({n})',
  multiHint: 'Arrossega per moure’ls junts. Gira’ls amb la nansa de dalt.',
  row: 'En fila',
  rowTitle: 'Duplica en fila',
  rowPerRow: 'Per fila',
  rowRows: 'Files',
  rowGap: 'Separació',
  rowRowGap: 'Entre files',
  rowDir: 'Direcció',
  rowDirRight: 'Cap a la dreta',
  rowDirDown: 'Cap avall',
  rowDirLeft: 'Cap a l’esquerra',
  rowDirUp: 'Cap amunt',
  rowDirEl: 'Com l’element',
  rowGroup: 'Agrupa-ho tot',
  rowStep: 'Pas entre centres: {n}',
  rowMake: 'Crea {n} còpies',
  rowMake1: 'Crea 1 còpia',
  rowTooMany: 'Massa còpies (màxim {n})',
  rowNone: 'Posa més d’un element per fila o més d’una fila.',
  rowHint: 'La fila es veu en taronja sobre el plànol.',
  total: 'Total',
  drawHint: 'Toca els punts successius; «Fet» per acabar.',
  done: 'Fet',
  undoPoint: 'Desfés punt',
  needPoints: 'Calen almenys {n} punts.',
  nPoints: '{n} punts',
  vertexHint: 'Arrossega els cercles per canviar la forma; toca un «+» per afegir un punt.',
  // Fase 3 · treball de camp
  locate: 'Ubicació',
  gpsSearching: 'Cercant el GPS…',
  gpsAcc: 'Precisió ±{n} m',
  gpsOutside: 'Fora de l’àrea capturada ({n} m)',
  gpsDenied: 'Permís d’ubicació denegat. Activa’l als ajustos del navegador i torna-ho a provar.',
  gpsCenter: 'Centra',
  gpsFollow: 'Segueix',
  gpsOffBtn: 'Atura',
  calibrate: 'Corregeix',
  calibHint: 'Toca al plànol el punt on ets ara mateix. El GPS d’una tauleta pot fallar 5–10 m; així es corregeix.',
  calibFar: 'Això és a més de {n} m del que diu el GPS: toca el punt on ets de veritat.',
  calibActive: 'Correcció {n} m',
  calibReset: 'Treu la correcció',
  addHere: 'Afegeix aquí',
  recent: 'Recents',
} as const;

const es: Record<keyof typeof ca, string> = {
  appName: 'Plano Festival',
  newPlan: 'Nuevo plano',
  myPlans: 'Mis planos',
  empty: 'Todavía no tienes ningún plano. Crea uno y captura el sitio donde harás el festival.',
  delete: 'Borrar',
  deleteAsk: '¿Quieres borrar «{name}»? No se puede deshacer.',
  cancel: 'Cancelar',
  back: 'Atrás',
  plans: 'Planos',
  searchPlaceholder: 'Busca un parque, plaza o dirección…',
  search: 'Buscar',
  noResults: 'Sin resultados. Prueba con otro nombre o añade la población.',
  searchError: 'No se ha podido buscar. ¿Hay conexión?',
  osmCredit: 'Datos de búsqueda © colaboradores de OpenStreetMap',
  myLocation: 'Dónde estoy',
  gpsError: 'No puedo obtener la ubicación. Comprueba que el GPS y el permiso de ubicación están activados.',
  layerOrto: 'Ortofoto',
  layerTopo: 'Mapa',
  planName: 'Nombre del plano',
  capture: 'Captura el plano',
  capturing: 'Descargando la imagen…',
  frameHint: 'Mueve y amplía el mapa hasta que el marco abarque todo el espacio.',
  reduced: 'Resolución reducida (zona grande)',
  tooBig: 'Demasiado grande: acerca el mapa (máx. 2 km)',
  offline: 'Hace falta conexión para capturar. Una vez capturado, el plano funciona sin conexión.',
  captureError: 'No se ha podido capturar: {msg}',
  untitled: 'Plano sin nombre',
  measure: 'Medir',
  grid: 'Cuadrícula',
  info: 'Detalles',
  fit: 'Ajustar',
  measureHint: 'Toca dos puntos para medir. Arrástralos para ajustar.',
  loading: 'Cargando…',
  notFound: 'No se ha encontrado este plano.',
  surface: 'Superficie',
  resolution: 'Resolución',
  source: 'Fuente',
  capturedOn: 'Capturado',
  crs: 'Sistema',
  gridNorth: 'Desviación del norte',
  close: 'Cerrar',
  cmPerPx: '{n} cm por píxel',
  // ---- fase 2: editor
  add: 'Añadir',
  pickHint: 'Toca el punto del plano donde lo quieres poner',
  pickCenter: 'En el centro',
  pickGps: 'Dónde estoy',
  gpsWait: 'Buscando el GPS…',
  outsideArea: 'Este punto está fuera del área capturada.',
  addTitle: '¿Qué pones aquí?',
  addPlaceholder: 'Escribe: carpa 3x3 · escenario 10x8 · 4 sillas…',
  addCustom: 'Crea «{text}» (elemento propio)',
  addBrowse: 'O elige del catálogo',
  label: 'Nombre',
  width: 'Ancho',
  depth: 'Fondo',
  diameter: 'Diámetro',
  rotation: 'Giro',
  duplicate: 'Duplicar',
  deleteVertex: 'Borrar punto',
  addPoints: 'Añadir puntos',
  length: 'Longitud',
  perimeter: 'Perímetro',
  undo: 'Deshacer',
  redo: 'Rehacer',
  snap: 'Imán',
  summary: 'Resumen',
  summaryEmpty: 'Todavía no hay ningún elemento.',
  // ---- fase 4: exportación
  export: 'Exportar',
  exportTitle: 'Exportar el plano',
  legend: 'Leyenda',
  exPaper: 'Papel',
  exOrient: 'Orientación',
  exAuto: 'Automática',
  exLandscape: 'Apaisado',
  exPortrait: 'Vertical',
  exArea: 'Zona',
  exAreaAll: 'Todo el mapa',
  exAreaFit: 'Ajustada a los elementos',
  exFormat: 'Formato',
  exSave: 'Guardar',
  exShare: 'Compartir',
  exMaking: 'Preparando la hoja…',
  exMakingFile: 'Creando el archivo…',
  exError: 'No se ha podido crear el archivo: {msg}',
  exScale: 'Escala 1:{n}',
  exScaleNote: 'impreso en {paper} al 100 %',
  exDate: 'exportado el {date}',
  exHint: 'Imprímelo al 100 % (sin «ajustar a la página») para que la escala sea la real.',
  // ---- selección múltiple y grupos
  select: 'Seleccionar',
  selectHint: 'Toca elementos para añadirlos o quitarlos, o arrastra sobre el vacío para marcar varios. Con dos dedos mueves el mapa.',
  nSelected: '{n} seleccionados',
  selAll: 'Todos',
  selSame: 'Mismo tipo',
  arrange: 'Ordenar',
  alignLeft: 'Alinear a la izquierda',
  alignHCenter: 'Centrar horizontalmente',
  alignRight: 'Alinear a la derecha',
  alignTop: 'Alinear arriba',
  alignVMiddle: 'Centrar verticalmente',
  alignBottom: 'Alinear abajo',
  distH: 'Repartir horizontalmente (mínimo 3)',
  distV: 'Repartir verticalmente (mínimo 3)',
  group: 'Agrupar',
  ungroup: 'Desagrupar',
  selectGroup: 'Seleccionar el grupo ({n})',
  multiHint: 'Arrastra para moverlos juntos. Gíralos con el tirador de arriba.',
  row: 'En fila',
  rowTitle: 'Duplicar en fila',
  rowPerRow: 'Por fila',
  rowRows: 'Filas',
  rowGap: 'Separación',
  rowRowGap: 'Entre filas',
  rowDir: 'Dirección',
  rowDirRight: 'Hacia la derecha',
  rowDirDown: 'Hacia abajo',
  rowDirLeft: 'Hacia la izquierda',
  rowDirUp: 'Hacia arriba',
  rowDirEl: 'Como el elemento',
  rowGroup: 'Agrupar todo',
  rowStep: 'Paso entre centros: {n}',
  rowMake: 'Crear {n} copias',
  rowMake1: 'Crear 1 copia',
  rowTooMany: 'Demasiadas copias (máximo {n})',
  rowNone: 'Pon más de un elemento por fila o más de una fila.',
  rowHint: 'La fila se ve en naranja sobre el plano.',
  total: 'Total',
  drawHint: 'Toca los puntos sucesivos; «Hecho» para acabar.',
  done: 'Hecho',
  undoPoint: 'Deshacer punto',
  needPoints: 'Hacen falta al menos {n} puntos.',
  nPoints: '{n} puntos',
  vertexHint: 'Arrastra los círculos para cambiar la forma; toca un «+» para añadir un punto.',
  // Fase 3 · trabajo de campo
  locate: 'Ubicación',
  gpsSearching: 'Buscando el GPS…',
  gpsAcc: 'Precisión ±{n} m',
  gpsOutside: 'Fuera del área capturada ({n} m)',
  gpsDenied: 'Permiso de ubicación denegado. Actívalo en los ajustes del navegador y vuelve a probar.',
  gpsCenter: 'Centrar',
  gpsFollow: 'Seguir',
  gpsOffBtn: 'Parar',
  calibrate: 'Corregir',
  calibHint: 'Toca en el plano el punto donde estás ahora mismo. El GPS de una tablet puede fallar 5–10 m; así se corrige.',
  calibFar: 'Eso está a más de {n} m de lo que dice el GPS: toca el punto donde estás de verdad.',
  calibActive: 'Corrección {n} m',
  calibReset: 'Quitar la corrección',
  addHere: 'Añadir aquí',
  recent: 'Recientes',
};

export type Lang = 'ca' | 'es';
export type Key = keyof typeof ca;
const dicts: Record<Lang, Record<Key, string>> = { ca, es };

function loadLang(): Lang {
  try {
    const v = localStorage.getItem('lang');
    if (v === 'ca' || v === 'es') return v;
  } catch {
    /* sense localStorage */
  }
  return 'ca';
}

let lang: Lang = loadLang();
const listeners = new Set<() => void>();

export function setLang(l: Lang) {
  lang = l;
  try {
    localStorage.setItem('lang', l);
  } catch {
    /* ignora */
  }
  document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function translate(key: Key, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Format de nombre segons l'idioma (coma decimal). */
export function fmt(n: number, digits = 1): string {
  return n.toLocaleString(lang === 'ca' ? 'ca-ES' : 'es-ES', { maximumFractionDigits: digits });
}

/** Longitud llegible: metres fins a 1 km, després km. */
export function fmtLen(m: number): string {
  return m < 1000 ? `${fmt(m, 0)} m` : `${fmt(m / 1000, 1)} km`;
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString(lang === 'ca' ? 'ca-ES' : 'es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Hook: re-renderitza el component quan canvia l'idioma. */
export function useT() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((x) => x + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);
  return { t: translate, lang, setLang };
}

document.documentElement.lang = lang;
