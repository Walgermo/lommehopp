# Lommehopp på egen server

På Vercel bruker spillet privat Blob-lagring. På en egen server bruker det SQLite på en varig, skrivbar disk. Bruk en oppdatert Node.js 24.x. Spillet og topplistene ligger på samme domene. En ren statisk vert som bare leverer `dist/` har ingen toppliste.

## Lokal kjøring

Kjør fra prosjektmappen.

```sh
npm ci
npm test
npm run build
npm start
```

Åpne [spillet lokalt](http://127.0.0.1:4173/). Bruk `DB_PATH=:memory: npm start` for en økt som kaster alle poeng ved avslutning.

## Vercel

1. Importer GitHub-prosjektet med Vite, Node.js 24.x, byggkommando `npm run build` og utmappe `dist`. [vercel.json](vercel.json) sender spillsiden, topplisten og delingslenkene til [Node-funksjonen](api/game.mjs). Resten av filene leveres direkte fra Vercel.
2. Koble til en **privat** Vercel Blob i produksjon, helst i Stockholm (`arn1`). Tilkoblingen setter `BLOB_READ_WRITE_TOKEN` på serveren. Hold tokenet utenfor Git og klientbygget. Ikke sett `DB_PATH`. Kjør en ny utrulling når du endrer miljøet.
3. Bruk separat lagring til forhåndsvisninger hvis du vil teste topplisten der. Uten lagring på Vercel returnerer resultattjenesten 503. Lokalt bruker `npm run dev` en midlertidig SQLite-database.
4. Kontroller `/api/scores?period=day`, del en fullført runde og sjekk at lenken og PNG-bildet fungerer i et nytt nettleservindu.

[Blob-lagringen](blob-boards.mjs) bruker ett JSON-dokument per konkurranse og fjellkode under `lommehopp/v1/`. For de siste sju dagene lagres beste resultat per navn per dag. Eldre data komprimeres til én rekord per navn. ETag beskytter samtidige oppdateringer. Delingslenker bruker egne resultatmarkører uten kallenavn. Forespørselsgrensene gjelder per funksjonsinstans. Hold øye med størrelsen på dokumentene og vurder en database ved høy trafikk.

## Egen server

1. Bygg som over. Kopier `dist/`, `cards/`, `server.mjs`, `blob-boards.mjs`, `package.json` og hele `src/` fra samme bygg til serveren, med mappestrukturen intakt. Hold databasen utenfor byggmappen og utenfor kataloger som erstattes ved ny utrulling.
2. La en prosessbehandler starte `node server.mjs` med en egen bruker og automatisk omstart. Gi brukeren skrivetilgang til for eksempel `/var/lib/lommehopp` og sett `DB_PATH=/var/lib/lommehopp/scores.sqlite`. Kontroller at filen overlever omstart og ny utrulling.
3. Sett opp HTTPS og videresend hele domenet, inkludert `/api/`, `/duell/`, `/hopp/`, `/tur/` og `/fri/`, til serveren på port 4173. La mellomtjeneren komprimere JavaScript og CSS og følge serverens cache-hoder. Unngå mellomlagring av API-svar.
4. Kontroller at `/api/scores?period=day` og `/api/scores?sport=jump&scoring=points&period=day` returnerer JSON, og at lagrede resultater vises fra en annen nettleser. Ta sikkerhetskopi med SQLite-verktøyets `.backup` og prøv gjenoppretting på en separat kopi.

| Miljøvariabel | Standard | Forklaring |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bruk `0.0.0.0` om verten krever det. Begrens tilgangen til porten. |
| `PORT` | `4173` | HTTP-port. |
| `DB_PATH` | `data/scores.sqlite` | Lokal SQLite-fil. WAL og tilhørende filer ligger i samme mappe. |
| `TRUST_PROXY` | `0` | Sett til `1` bare dersom all trafikk går gjennom en betrodd mellomtjener som alltid erstatter `X-Real-IP` med riktig klientadresse. Ellers deler klientene bak mellomtjeneren samme grense. |

## Konkurranseregler og data

- `GET /api/scores?period=day`, `week` eller `all` viser opptil 20 navn med lavest tid i millisekunder. Nytt døgn begynner ved midnatt i Oslo. Ny uke begynner mandag.
- `POST /api/scores` tar JSON, for eksempel `{"name":"Ravn","start":0,"inputs":[]}`. Hver endring i `inputs` er `[steg,retning]`, der steg telles fra null ved 120 Hz i interne tidsenheter. Retningen er sideveis len (−1, 0, 1) pluss fire ganger trim (−1 senk, 0 slipp, 1 løft). Legg til 16 for et lite hopp i dette steget. Neste steg bruker samme retning uten hopp. Serveren beregner løpet på nytt. Svaret inneholder `name`, tiden `ms` for det innsendte løpet og `rank` for navnets beste tid gjennom tidene. Ved lik tid deles plasseringen.
- Hoppbakken bruker `/api/scores?sport=jump&scoring=points`. Feltet `ms` inneholder tideler av poeng. `details` gir centimeter, lengdepoeng, stil, vind og dommerkarakterer. Poengverdiene er i tideler. Uten `scoring` beholdes den eldre protokollen med centimeter for lengdearkivet.
- `GET /api/scores?scoring=fall` henter beste fall på tvers av grener. Ved POST tar du med `sport`, eventuelt `seed` og `ticks`, samt `model` og styredata. Serveren beregner hele fallpoeng ved å simulere kroppen og deformasjonen av snøen. `details.speed` angis i tidels km/t. Nye fall har også `heightCm` (maksimal høyde), `airCm` (samlet vannrett svevlengde) og `airBonus` (hele poeng før multiplikasjon). Serveren beregner alle tre. Kjør `node tools/rig-data.mjs` dersom GLB-modellenes ledd endres.
- Bruk `POST /api/scores?sport=jump&scoring=points` med samme JSON som over. `start` er nå et heltall fra −9 til 9. `inputs` styrer skivinkelen med −1, 0 eller 1. Verdien 2 betyr sats i ett steg, og kan gis høyst én gang. Deretter går styringen til 0 hvis ingen ny verdi er oppgitt. Serveren godkjenner bare hopp med gyldig landing og beregner selv lengden, stilen og vindkompensasjonen.
- Frikjøring bruker `/?fri` eller `/?fri=123456`. Bruk `GET /api/scores?sport=tur&seed=123456&period=day` for dagens resultater, eller bytt til `week` eller `all`. Bruk `POST /api/scores?sport=tur&seed=123456` for å registrere en tur. Styredata er like som for Fjellside. Ta med heltallet `ticks` for antall simulerte steg til stopp, fall eller ti minutter. Maksverdien ligger i `src/wild.js`. Grensen for forespørsler er 2 MiB for lange turer og 128 KiB ellers. Serveren gjenskaper fjellet og kjører turen på nytt. Feltet `ms` inneholder her poeng. Tabellene `free_runs` og `free_cards` opprettes automatisk og skiller fjellkodene.
- Serveren lagrer beste resultat per konkurranse, navn og Oslo-dato. Store og små bokstaver regnes som samme navn. Navn er offentlige og kan brukes av flere. Oppfordre spillere til å bruke kallenavn. Avklar moderering, sletting og kontaktpunkt før offentlig lansering.
- Styringen og IP-adressen lagres ikke i databasen. Forespørselsgrensen per IP er 20 innsendinger og 120 oppslag per kalenderminutt. Den ligger i minnet til serverprosessen. Sjekk eventuelle logger hos verten separat.
- Serveren forkaster ugyldige løp, men kan ikke skille automatisert styring fra menneskelig styring. Ved endringer i løype eller fysikk som påvirker resultater, arkiver databasen og bruk en ny `DB_PATH` for en ny konkurranse.

### Nye resultater

Den brattere utgaven av Granskaret bruker `granskaret_v2_scores` og `granskaret_v2_challenges`. Tidligere tabeller bevares separat. Gamle tider og utfordringer i fjellsiden er ikke overført. Hagehoppet beholder `mini_jumps` og `mini_jump_challenges`. Dag og natt påvirker bare presentasjonen.

## Deling og Open Graph

Sett `PUBLIC_URL` til nettstedets offentlige HTTPS-opprinnelse, for eksempel `https://spill.eksempel.no`. Spillet skal ligge i roten på domenet. Alle rutene må nå den samme serveren. En sosial forhåndsvisning krever at tjenesten kan hente både HTML-siden og PNG-filen uten pålogging. Unngå å erstatte dynamiske sider med en statisk kopi av index.html.

Deling av et resultat oppretter en anonym utfordring. Serveren beregner resultatet fra startsted og styring. Den lagrer tid eller lengde uten kobling til kallenavn eller spiller. Like resultater i samme konkurranse får samme lenke. Det er ikke nødvendig å delta på topplisten for å dele en utfordring.

- `POST /api/challenge` og `POST /api/challenge?sport=jump&scoring=points` tar `start` og `inputs` på samme måte som topplisten.
- `GET /duell/<millisekunder>` leverer ferdige Open Graph- og Twitter-metadata i HTML. `GET /duell/<millisekunder>.png` gir bildet i 1200 × 630 piksler.
- `GET /hopp/<centimeter>` og `GET /hopp/<centimeter>.png` gir tilsvarende side og bilde med hopplengden i meter. Nye poengutfordringer har adresseformatet `/hopp/p/<tideler>` og tilhørende PNG. Nettstedets egne delingsbilder er `/lommehopp.png` for tidsjakt og `/hopp.png` for skihopp.
- `POST /api/challenge?sport=tur&seed=123456` krever også `ticks` og returnerer lenke til `/tur/<fjellkode>/<poeng>`. Gamle kort under `/fri/` støttes med `sport=fri`. I databasen skiller negative fjellkoder de åpne turene fra eldre turer. Legg til `.png` for kortet. Standardbildet er `/fri.png`.
- `cards/template.deflate`, `cards/fri.deflate` og `cards/jump.deflate` inneholder motiv og tegnmasker fra spillet. Ved grafikkendringer kan de bygges med `node tools/render-card.mjs` mens Vite kjører på port 5184, etterfulgt av `npm run build`. Verktøyet bruker lokal Chrome. Oppgi en annen Vite-adresse med `BASE`.
- Bevar alle utfordringstabellene når gamle lenker skal virke videre. Ved ny konkurranse med annen fysikk bør en ny versjon ha egen adresse.
