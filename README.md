# Plànol Festival

App per a tauleta (PWA, sense servidor) per fer el plànol d'un espai de festival: cerques el lloc,
captures l'ortofoto **a escala real** i hi col·loques elements amb les seves mides.

## Estat (Fases 1 i 2 fetes)
**Fase 1 — captura a escala**
- Cerca de lloc (Nominatim) i botó **On sóc** (GPS).
- Captura de l'**Ortofoto Territorial de l'ICGC** (25 cm/píxel) del marc que triïs, en **UTM 31N (EPSG:25831)**:
  1 píxel = una mida exacta en metres, sense la deformació del Web Mercator.
- Es desa al dispositiu (IndexedDB): un cop capturat, **el plànol funciona sense connexió**.
- Visor: desplaçar, pessic per ampliar, quadrícula en metres, barra d'escala, nord, **cinta mètrica** (punts arrossegables).

**Fase 2 — editor**
- **＋ Afegir**: toques un punt del plànol (o **On sóc** amb GPS / **Al centre**) i escrius què hi vols posar.
  El text s'entén: `carpa`, `carpa 3x3`, `4 cadires`, `escenari 10 per 8`, `bidó 0,8`, `punt d'aigua`… en català o castellà.
- Catàleg amb **mides reals** per defecte (escenari, carpes, WC, barres, food trucks, generadors, taules, cadires,
  bidons, altaveus, llums, quadres, accessos, zones…).
- **Vall i cablejat** es dibuixen punt a punt (amb la longitud en directe); les **zones** són polígons amb la superfície.
- Moure, girar (salts de 15°), redimensionar (amb imant a 0,5 / 0,25 / 0,1 m segons el zoom), amplada/fons/gir numèrics,
  duplicar, esborrar, afegir/esborrar vèrtexs, **desfés / refés**, **resum** d'unitats, metres de vall i m² de zona.
- Autodesat continu al dispositiu.
- Interfície en català i castellà.

**Encara no**: edició de diversos elements alhora/grups, punt GPS en directe (Fase 3), exportació PDF/PNG amb llegenda (Fase 4),
app instal·lable i shell fora de línia (Fase 5).

## Comandes
    npm install
    npm run dev        # desenvolupament
    npm test           # proves de geometria/escala
    npm run build      # sortida a dist/
    node e2e/phase1.mjs  # prova extrem a extrem: captura i visor (cal `npm run build` abans; Playwright global; necessita xarxa a ICGC/Nominatim)
    node e2e/phase2.mjs  # prova extrem a extrem: editor (cal `npm run build` abans: serveix `dist/`)

## Dades i llicències
- Ortofoto: © Institut Cartogràfic i Geològic de Catalunya (atribució visible a l'app i a les exportacions).
- Cerca: Nominatim / © col·laboradors d'OpenStreetMap (ODbL). Es cerca només en prémer "Cerca" (política d'ús).

## Com es garanteix l'escala
`src/geo/capture.ts` demana al WMS una imatge de `w × h` píxels d'un rectangle UTM de `w·p × h·p` metres
(`p` = metres/píxel). `bbox`, `w`, `h` i `p` es desen junts, i les proves comproven que quadren.
