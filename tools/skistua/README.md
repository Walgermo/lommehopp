# Skistua

Åpne Skihopperbyggeren.html direkte i nettleseren. Alle modeller, fonter, bildelag og lyder ligger i fila. WebGL 2 er nødvendig for 3D. Trykk på knappen i forkant av dreieskiva for å pause eller fortsette. Redusert bevegelse starter med stillestående skive. Første trykk starter «Fjorden at Dusk». Noten styrer musikken, og høyttaleren styrer effektene. Valgene huskes hver for seg. Musikken er levert til Lommehopp og omfattes ikke av kodelisensen.

## Bygg og test

Bruk Node 24 og kjør `npm ci` i prosjektroten. Kjør deretter kommandoene under fra `tools/skistua`. Bygget henter hoppere, silhuetten, musikk og fonter fra prosjektet og skriver `Skihopperbyggeren.html` i samme mappe.

```sh
node build.mjs
node test.mjs
node qa.mjs
node inspect.mjs
```

Testene bruker Chrome og Playwright WebKit. test.mjs går gjennom stilkombinasjonene og tester støt. qa.mjs sjekker rotasjon, lys, berøring, lyd og lagring. inspect.mjs tar skjermbilder. Legg til #inspect i adressen for å lese globalen window.__THREE_GAME_DIAGNOSTICS__.

## Lys og bevegelse

Blender-scenen Skistua.blend har benk, kopp, grantrær og lyskilder. To lyssettinger er forhåndsrendret fra samme kamera. workshop.js blander disse og endrer lysstyrken på modellen i sanntid. Kameraet er fast slik at rommet og modellene beholder riktig perspektiv. Dreieplaten og knappen er i Three.js. Snø og damp er små shaderflater med egne koordinater. Korte lyder av stoff, tre, plast og spenner syntetiseres lokalt med Web Audio. Lydnivået på hvert treff styres av hastigheten ved kontakt.

Bygg lyslagene på nytt ved behov med Blender 5.3 og cwebp. Kjør i en tom kopi av arbeidsmappa hvis du har egne endringer i Blender-fila. Første kommando gjenskaper også Skistua.blend fra grunnen av.

```sh
blender -b -P lodge.py
cwebp -q 94 warm.png -o warm.webp
cwebp -q 94 cool.png -o cool.webp
node build.mjs
```

## Lagring og senere integrasjon

Nøkkelen lommehopp-skistue-demo-v2 inneholder tre plasser med enten null eller et oppsett. Versjon 2 bruker heltall som variant-ID per del og palett-ID i colors. Behold rekkefølgen i parts og palette, eller lag en ny versjon med eksplisitt migrering. Første versjon leses fortsatt. Ingen konto, opplasting eller automatisk synkronisering. Lokal lagring for filer kan avhenge av nettleser og filsti. Ingen endringer i spillfysikk eller konkurranser.

Ved senere synkronisering bør serveren hente eier fra innlogget sesjon og validere kun kjente deler, variant-ID-er og farger for riktig versjon. Fysikkverdier, matriser og filer skal ikke sendes fra klienten.
