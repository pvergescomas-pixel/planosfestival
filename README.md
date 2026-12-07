# Plànol Festival

App per a tauleta (PWA, sense servidor) per fer el plànol d'un espai de festival: cerques el lloc,
captures l'ortofoto **a escala real** i hi col·loques elements amb les seves mides.

## Estat (Fase 1 feta)
- Cerca de lloc (Nominatim) i botó **On sóc** (GPS).
- Captura de l'**Ortofoto Territorial de l'ICGC** (25 cm/píxel) del marc que triïs, en **UTM 31N (EPSG:25831)**:
  1 píxel = una mida exacta en metres, sense la deformació del Web Mercator.
- Es desa al dispositiu (IndexedDB): un cop capturat, **funciona sense connexió**.
- Visor: desplaçar, pessic per ampliar, quadrícula en metres, barra d'escala, nord, **cinta mètrica** (punts arrossegables).
- Interfície en català i castellà.

## Comandes
    npm install
    npm run dev        # desenvolupament
    npm test           # proves de geometria/escala
    npm run build      # sortida a dist/
    node e2e/phase1.mjs  # prova extrem a extrem (Playwright global; necessita xarxa a ICGC/Nominatim)

## Dades i llicències
- Ortofoto: © Institut Cartogràfic i Geològic de Catalunya (atribució visible a l'app i a les exportacions).
- Cerca: Nominatim / © col·laboradors d'OpenStreetMap (ODbL). Es cerca només en prémer "Cerca" (política d'ús).

## Com es garanteix l'escala
`src/geo/capture.ts` demana al WMS una imatge de `w × h` píxels d'un rectangle UTM de `w·p × h·p` metres
(`p` = metres/píxel). `bbox`, `w`, `h` i `p` es desen junts, i les proves comproven que quadren.
