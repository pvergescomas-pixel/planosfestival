# Plànol Festival

App per a tauleta (PWA, sense servidor) per fer el plànol d'un espai de festival: cerques el lloc,
captures l'ortofoto **a escala real** i hi col·loques elements amb les seves mides.

## Estat (Fases 1, 2 i 3 fetes)
**Fase 1 — captura a escala**
- Cerca de lloc (Nominatim) i botó **On sóc** (GPS).
- Captura de l'**Ortofoto Territorial de l'ICGC** (25 cm/píxel) del marc que triïs, en **UTM 31N (EPSG:25831)**:
  1 píxel = una mida exacta en metres, sense la deformació del Web Mercator.
- Es desa al dispositiu (IndexedDB). Visor: desplaçar, pessic, quadrícula, barra d'escala, nord, **cinta mètrica**.

**Fase 2 — editor**
- **＋ Afegir**: toques un punt i escrius què hi vols posar: `carpa`, `carpa 3x3`, `4 cadires`, `escenari 10 per 8`,
  `bidó 0,8`, `punt d'aigua`… en català o castellà. Catàleg amb **mides reals** (escenari, carpes, WC, barres, food trucks,
  generadors, taules, cadires, bidons, altaveus, llums, quadres, accessos, zones…).
- **Vall i cablejat** punt a punt (longitud en directe); **zones** amb superfície.
- Moure, girar, redimensionar (imant), valors numèrics, duplicar, esborrar, vèrtexs, **desfés / refés**, **resum**, autodesat.

**Fase 3 — treball de camp**
- **📍 Ubicació**: punt blau amb el cercle de **precisió real** (en metres) sobre el plànol, qualitat (verda/groga/vermella),
  avís si ets fora de l'àrea capturada, **Segueix** (el plànol et segueix; es deixa de seguir si el mous a mà) i la pantalla
  no s'apaga mentre camines.
- **Afegeix aquí**: un toc i l'element queda on ets.
- **Corregeix**: el GPS d'una tauleta falla 5–10 m i l'ortofoto és exacta; toques on ets de veritat i tota la posició
  (i els «Afegeix aquí») es corregeix amb aquella diferència.
- **Recents** al selector d'elements i **notes de camp** (arbre, obstacle/perill, nota, punt de referència).
- **Funciona sense connexió**: l'app s'instal·la a la pantalla d'inici i s'obre sense Wi-Fi (service worker); els plànols ja
  capturats i el GPS no necessiten internet. (Capturar un lloc nou sí que en necessita.)
- Els canvis es copien a l'instant a un diari local abans d'anar a la base de dades: tancar o recarregar just després d'un canvi no el perd.

**Encara no**: edició de diversos elements alhora/grups, exportació PDF/PNG amb llegenda (Fase 4), brúixola.

## Comandes
    npm install
    npm run dev        # desenvolupament
    npm test           # proves unitàries (geometria, escala, GPS, catàleg, seguretat, service worker…)
    npm run build      # sortida a dist/
    npm run e2e        # build + proves extrem a extrem amb un navegador real (Playwright global; necessita xarxa a ICGC/Nominatim)
    node tools/make-icons.mjs   # regenera les icones PNG a partir de public/icon.svg

## Seguretat i privadesa
L'app és **estàtica**: no hi ha servidor, comptes, cookies ni analítica. Els plànols es queden **només al teu dispositiu**.
- **Què surt del dispositiu**: el text que cerques (a Nominatim, només en prémer «Cerca»), les imatges de mapa de la zona que mires
  i la captura (a l'ICGC: l'àrea en coordenades UTM). La posició GPS **mai** es comunica: només serveix per dibuixar el punt.
  Aquests serveis veuen l'origen de la pàgina (`strict-origin`), no la ruta.
- **Content-Security-Policy** estricta (`src/csp.ts`): sense scripts en línia ni `eval`; només es pot parlar amb l'ICGC i Nominatim.
  Una prova comprova que els servidors que usa el codi són exactament els permesos, i una altra intenta de debò injectar codi,
  llegir-ne un manejador `onclick` i enviar dades a un servidor aliè perquè el navegador ho talli.
- **Dades de tercers no fiables**: la resposta de Nominatim es valida (`src/geo/search.ts`) i només es mostra com a text;
  el que es llegeix del disc (recents, diari de canvis) també es valida.
- **Service worker** (`sw.template.js`): només toca peticions GET del mateix origen; mai desa ni intercepta res d'altres servidors;
  sense `importScripts`, `eval` ni missatges. Té proves que l'executen amb stubs.
- **Cadena de subministrament**: 5 dependències d'execució, totes amb hash d'integritat al `package-lock.json`; `npm audit` sense
  vulnerabilitats; `ignore-scripts` (cap dependència executa codi en instal·lar-se); les accions de GitHub van **fixades pel hash del commit**;
  permisos mínims al workflow; Dependabot proposa actualitzacions (les revises tu).
- **GitHub Pages**: totes les pàgines d'un mateix usuari comparteixen l'origen `usuari.github.io` (i per tant IndexedDB/localStorage).
  Publica-ho en un compte que no tingui altres webs de tercers, o amb un domini propi.

## Dades i llicències
- Ortofoto: © Institut Cartogràfic i Geològic de Catalunya (atribució visible a l'app i a les exportacions).
- Cerca: Nominatim / © col·laboradors d'OpenStreetMap (ODbL). Es cerca només en prémer "Cerca" (política d'ús).

## Com es garanteix l'escala
`src/geo/capture.ts` demana al WMS una imatge de `w × h` píxels d'un rectangle UTM de `w·p × h·p` metres
(`p` = metres/píxel). `bbox`, `w`, `h` i `p` es desen junts, i les proves comproven que quadren.
