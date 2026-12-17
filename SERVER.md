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

## Fjordrush

`npm start` og `npm run dev` tilbyr spillrom på `/ws/rush`. Åpne [Fjordrush lokalt](http://127.0.0.1:4173/fjordrush.html) i to vinduer for å teste. På et betrodd lokalnett kan du kjøre `HOST=0.0.0.0 DB_PATH=:memory: npm start` etter bygging. Åpne siden via maskinens lokale IP-adresse på port 4173 før du kopierer romlenken. Da kan andre på nettverket nå spillet og API-et.

Én Node-prosess eier alle rommene. Serveren oppdaterer løpet 60 ganger i sekundet og sender løpstilstanden 15 ganger i sekundet. Hver oppdatering kjører to fysikksteg på 1/120 sekund med samme skimotor som i Frikjøring. Serveren beregner målpasseringen mellom stegene. Rom og seiersrekker ligger i minnet, separat fra topplistene for solospill. Ved brudd har samme fane fem sekunder på å koble til igjen. En omstart avslutter løpene.

Ved delt drift setter du `VITE_RUSH_URL=wss://<spillvert>/ws/rush` under bygging av klienten og `RUSH_ORIGINS=https://lommehopp.com,https://www.lommehopp.com` på Node-verten. Send WebSocket-oppgraderinger på `/ws/rush` til samme vedvarende prosess. Bruk samme versjon av terrenget på klient og server. Vercel bygger med `npm run build -- --mode public`. Der er både Fjordrush og Triksparken merket «Kommer snart». Sidene utelates fra bygget, og API-et avviser Triksparken selv om en spillvert er konfigurert.

## Vercel

1. Importer GitHub-prosjektet med Vite, Node.js 24.x, byggkommando `npm run build` og utmappe `dist`. [vercel.json](vercel.json) sender spillsiden, topplisten og delingslenkene til [Node-funksjonen](api/game.mjs). Resten av filene leveres direkte fra Vercel.
2. Koble til en **privat** Vercel Blob i produksjon, helst i Stockholm (`arn1`). Tilkoblingen setter `BLOB_READ_WRITE_TOKEN` på serveren. Hold tokenet utenfor Git og klientbygget. Ikke sett `DB_PATH`. Kjør en ny utrulling når du endrer miljøet.
3. Bruk separat lagring til forhåndsvisninger hvis du vil teste topplisten der. Uten lagring på Vercel returnerer resultattjenesten 503. Lokalt bruker `npm run dev` en midlertidig SQLite-database.
4. Kontroller `/api/scores?period=day`, del en fullført runde og sjekk at lenken og PNG-bildet fungerer i et nytt nettleservindu.

[Blob-lagringen](blob-boards.mjs) leser eldre data under `lommehopp/v1/`. Nye resultater og kontrollinformasjon ligger privat under `lommehopp/v1/integrity/`. Første endring på hver liste tar med gamle resultater uten å overskrive originalen. ETag beskytter samtidige oppdateringer. Ved høy trafikk bør en følge med på dokumentstørrelse og ventetid og vurdere en database. Bruk en egen privat butikk per miljø.

I produksjon har Vercel Firewall en felles grense på 60 POST-forespørsler til `/api/` per IP per minutt. Opprett tilsvarende regel på egen vert. Følg med på delte nettverk ved arrangementer.

## Egen server

1. Bygg som over. Kopier `dist/`, `cards/`, `server.mjs`, `blob-boards.mjs`, `vault.mjs`, `integrity.mjs`, `fall-score.mjs`, `rig-data.json`, `package.json` og hele `src/` fra samme bygg til serveren, med mappestrukturen intakt. Hold databasen utenfor byggmappen og utenfor kataloger som erstattes ved ny utrulling.
2. La en prosessbehandler starte `node server.mjs` med en egen bruker og automatisk omstart. Gi brukeren skrivetilgang til for eksempel `/var/lib/lommehopp` og sett `DB_PATH=/var/lib/lommehopp/scores.sqlite`. Kontroller at filen overlever omstart og ny utrulling.
3. Sett opp HTTPS og videresend hele domenet, inkludert `/api/`, `/duell/`, `/hopp/`, `/tur/` og `/fri/`, til serveren på port 4173. La mellomtjeneren komprimere JavaScript og CSS og følge serverens cache-hoder. Unngå mellomlagring av API-svar.
4. Kontroller at `/api/scores?period=day` og `/api/scores?sport=jump&scoring=points&period=day` returnerer JSON, og at lagrede resultater vises fra en annen nettleser. Ta sikkerhetskopi med SQLite-verktøyets `.backup` og prøv gjenoppretting på en separat kopi.

| Miljøvariabel | Standard | Forklaring |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bruk `0.0.0.0` om verten krever det. Begrens tilgangen til porten. |
| `PORT` | `4173` | HTTP-port. |
| `DB_PATH` | `data/scores.sqlite` | Lokal SQLite-fil. WAL og tilhørende filer ligger i samme mappe. |
| `TRUST_PROXY` | `0` | Sett til `1` bare dersom all trafikk går gjennom en betrodd mellomtjener som alltid erstatter `X-Real-IP` med riktig klientadresse. Ellers deler klientene bak mellomtjeneren samme grense. |

## Resultatkontroll

Ingen spiller trenger konto. Nettleseren lager en tilfeldig 256-bits spillerkode og lagrer den lokalt. Ved første gyldige innsending knytter serveren navnet til en HMAC av koden. Gamle resultater kan ikke bevise hvem som brukte et navn tidligere. Spillere kan overføre koden via pokalen og «Endre kallenavn». Den som har koden har tilgang til navnet. Ikke logg forespørselshoder, spillerkoder eller moderatornøkler.

1. Ved start sender klienten `POST /api/ticket` med `sport`, eventuell `seed`, JSON-feltene `name`, `model` og `start`, samt spillerkoden i `Authorization: Bearer <kode>`.
2. Bruk samme autorisasjon og `X-Run-Ticket` med den signerte billetten på `POST /api/scores`. Billetten varer i 30 minutter. Samme tur i frikjøring kan telle én gang på hver av tur- og fallistene med identisk styring og varighet. Et nytt forsøk krever ny billett.
3. Serveren simulerer runden. Avvik i spilletid, styrefrekvens eller regelmessighet kan gi `pending: true`. Resultatet venter da på manuell godkjenning. Slike signaler kan slå feil og avslører ikke alle former for automatisering.
4. For tilgang til `/admin.html` genererer du en privat, tilfeldig moderatornøkkel med `openssl rand -hex 32`. Oppbevar nøkkelen i en passordbehandler. Sett miljøvariabelen `LOMMEHOPP_ADMIN_HASH` til SHA-256 av nøkkelen som tekst uten linjeskift, kodet i små heksadesimale tegn. Uten variabelen er panelet stengt. Bruk HTTPS. Moderatorøkten utløper etter én time. Roter variabelen og rull ut på nytt for å oppheve eksisterende økter.
5. Velg liste og «Til kontroll». Se reprisen i egen fane og godkjenn eller skjul resultatet. Skjulte resultater kan gjenopprettes. Topplisteindeksen beholder dagsbeste og saker til kontroll. Etter sju dager komprimeres eldre ordinære resultater i indeksen. Hvert gyldig forsøk arkiveres separat under sesongens private `results/` med komprimerte styredata og opprinnelig kvittering. Arkivet har ingen automatisk utløpsdato. Modererte og uavklarte saker beholdes. Eldre resultater mangler repriser. Offentlige svar utelater styredata, koder og saksinformasjon.

## Konkurranseregler og data

- `GET /api/scores?period=day`, `week` eller `all` viser opptil 100 navn med lavest tid i millisekunder. Nytt døgn begynner ved midnatt i Oslo. Ny uke begynner mandag.
- `POST /api/scores` tar JSON, for eksempel `{"name":"Ravn","start":0,"inputs":[]}`. Hver endring i `inputs` er `[steg,retning]`, der steg telles fra null ved 120 Hz i interne tidsenheter. Retningen er sideveis len (−1, 0, 1) pluss fire ganger trim (−1 senk, 0 slipp, 1 løft). Legg til 16 for et lite hopp i dette steget. Neste steg bruker samme retning uten hopp. Serveren beregner løpet på nytt. Svaret inneholder `name`, tiden `ms` for det innsendte løpet og `rank` for navnets beste tid gjennom tidene. Ved lik tid deles plasseringen.
- Hoppbakken bruker `/api/scores?sport=jump&scoring=points`. Feltet `ms` inneholder tideler av poeng. `details` gir centimeter, lengdepoeng, stil, vind og dommerkarakterer. Poengverdiene er i tideler. Uten `scoring` beholdes den eldre protokollen med centimeter for lengdearkivet.
- `GET /api/scores?scoring=fall` henter beste fall på tvers av grener. Ved POST tar du med `sport`, eventuelt `seed` og `ticks`, samt `model` og styredata. Serveren beregner hele fallpoeng ved å simulere kroppen og deformasjonen av snøen. `details.speed` angis i tidels km/t. Nye fall har også `heightCm` (maksimal høyde), `airCm` (samlet vannrett svevlengde) og `airBonus` (hele poeng før multiplikasjon). Serveren beregner alle tre. Kjør `node tools/rig-data.mjs` dersom GLB-modellenes ledd endres.
- Bruk `POST /api/scores?sport=jump&scoring=points` med samme JSON som over. `start` er nå et heltall fra −9 til 9. `inputs` styrer skivinkelen med −1, 0 eller 1. Verdien 2 betyr sats i ett steg, og kan gis høyst én gang. Deretter går styringen til 0 hvis ingen ny verdi er oppgitt. Serveren godkjenner bare hopp med gyldig landing og beregner selv lengden, stilen og vindkompensasjonen.
- Frikjøring bruker `/?fri` eller `/?fri=123456`. Bruk `GET /api/scores?sport=tur&seed=123456&period=day` for dagens resultater, eller bytt til `week` eller `all`. Bruk `POST /api/scores?sport=tur&seed=123456` for å registrere en tur. Styredata er like som for Fjellside. Ta med heltallet `ticks` for antall simulerte steg til stopp, fall eller ti minutter. Maksverdien ligger i `src/wild.js`. Grensen for forespørsler er 2 MiB for lange turer og 128 KiB ellers. Serveren gjenskaper fjellet og kjører turen på nytt. Feltet `ms` inneholder her poeng. Tabellene `free_runs` og `free_cards` opprettes automatisk og skiller fjellkodene.
- `GET /api/scores?stats=today` teller unike kallenavn og fullførte runder per gren i dag, også fall. En frikjøring med to resultater gir ett arkivobjekt. `partial` betyr at tidligere runder bare er kjent fra bevarte rekorder. Navn og styredata følger ikke med. Ordinære lister gir `playersToday` for den valgte konkurransen før avgrensningen til topp 100.
- Ved nettbrudd forsøker klienten å sende samme signerte resultat på nytt frem til startbilletten utløper. Lokal kø overlever ny innlasting der nettleseren tillater lagring. `X-Run-Retry: 1` kan hente samme kvittering for identiske data. En annen styring eller kategori kan ikke overskrive resultatet.
- Serveren viser beste resultat per konkurranse, navn og Oslo-dato. Store og små bokstaver regnes som samme navn. Kallenavn er offentlige.
- Spillet lagrer ingen IP-adresser i databasen. I tillegg til brannmuren har hver serverprosess en grense på 20 innsendinger og 120 oppslag per IP per minutt. Billetter og moderatorhandlinger har separate tellere. Sjekk logger hos verten separat.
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

## Ny sesong

Sett servervariabelen `LOMMEHOPP_SEASON` til et nytt navn med 1–64 bokstaver (a–z, A–Z), tall, bindestrek eller understrek og rull ut på nytt. Alle grener, fjell, perioder og moderatorlister starter tomme. Et forsøk som ble startet før byttet må startes på nytt. Spillerkoder, kallenavn, delingslenker og lokale personlige rekorder beholdes. Nye sesonger importerer ikke gamle resultater. Gjenbruk forrige verdi for å vise den forrige sesongen, eller fjern variabelen og rull ut for å hente fram de opprinnelige listene.
