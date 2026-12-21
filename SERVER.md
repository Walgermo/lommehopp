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

## Spillerprofiler

Alle sologrener og topplister virker uten Supabase. Profilregistrering og nettspill i Fjordrush og Krasj krever Supabase Auth. Standardoppsettet bruker samme private lager som topplistene. `npm run dev` har flyktig lagring, mens `npm start` bruker SQLite. Gjesters utstyr forblir i nettleseren. De eksisterende topplistene og valideringen fungerer uavhengig av profilvalg.

Bruk et eget Supabase-prosjekt for spillet. Når spilleren bekrefter sletting med en ny kode, slettes både Auth-brukeren og spillerprofilen. Kjør `supabase link --project-ref <prosjekt>`, kontroller `supabase db push --dry-run` og kjør `supabase db push` i prosjektroten. Sett følgende variabler på spillserveren og start den på nytt.

| Variabel | Verdi |
| --- | --- |
| `LH_SUPABASE_URL` | Prosjektets HTTPS-adresse |
| `LH_SUPABASE_SECRET` | Hemmelig API-nøkkel, kun på serveren |

Bruk aldri `VITE_` for hemmeligheter. Ikke legg nøkler eller tilknytningsfiler i repoet. Skill produksjon og forhåndsvisninger. En ny Supabase-tabell flytter ikke automatisk gamle profiler. Behold spillets private signeringsnøkkel ved serverbytte. En eksplisitt `DB_PATH` isolerer lokale SQLite-tester fra skyen.

Aktiver e-post med bekreftelse i Supabase Auth. Sett nettstedets URL til spilladressen. Bruk [egen SMTP-avsender](https://supabase.com/docs/guides/auth/auth-smtp) med sendetilgang begrenset til spillets domene. Sett både «Confirm signup» og «Magic link» til [kodemalen](supabase/templates/code.html) med <code>{{ .Token }}</code>. Bruk åtte sifre, ti minutters gyldighet og minst 60 sekunder mellom utsendinger. Sett en samlet timegrense for e-post i Supabase. Spillserverens IP-grense gjelder per prosess. Bruk lokal Supabase med Mailpit med `npm start` ved utvikling, uten eksplisitt `DB_PATH`. Nettlesertestene bruker en isolert testinnboks.

`POST /api/profile` med `sendCode` starter bekreftelsen. Supabase Auth lagrer e-postadressen, også ved avbrutt registrering. Spillet knytter en unik Auth-ID til spillerprofilen først etter godkjent engangskode. Eldre profiler bruker `verify` før første tur i Fjordrush. Ikke logg forespørselskropper, koder eller e-postadresser.

Ved innlogging bruker klienten `sendCode` med `purpose: "login"` og deretter `login` med e-postadresse og engangskode. Denne flyten oppretter ingen konto. Serveren bruker bekreftet Auth-ID til å finne profilen. Supabase-økten deles aldri med klienten.

Den opprinnelige spillerkoden består av 32 tilfeldige byte. Serveren avleder separate HMAC-er for profilen og topplisten. Etter e-postinnlogging får spilleren en signert spillerkode knyttet til profilens unike ID. For eldre profiler kobles topplisteidentiteten til profilen når spillet åpnes med den opprinnelige spillerkoden. Hvis et reservert navn mangler etter innlogging på en ny enhet, åpne først spillet på den opprinnelige enheten, og logg så inn med e-post igjen.

Begge typer spillerkode er private. Innehaveren av koden kan laste eller endre profilen. Hold Authorization-headeren ute av logger. RLS og manglende klientprivilegier sperrer direktemodifikasjon. Bare spillets server kan oppdatere rekorder etter verifisert omspilling. Skytabellen har én rad per registrert spiller med navn, utstyrsvalg, personlige rekorder og dagsmål, begrenset til 8 KiB JSON. Bilder, modeller, lyd og repriser lagres ikke i Supabase. Fjordrush kan bruke Realtime til midlertidig overføring av løpstilstand mellom servere.

Følg med på lagringsplass og utgående trafikk i Supabase. Ved utilgjengelig profiltjeneste fungerer solospill og topplister videre. Nye spillere kommer ikke inn i nettspill. Endringer i utstyr forsøkes synkronisert ved ny tilkobling. Resultater som ikke nådde profilen kan fremdeles stå på topplisten.

## Krasj med 2–4 spillere

Krasj bruker samme romserver, profilbekreftelse og driftsinnstillinger som Fjordrush. Uten romserver er solospillet tilgjengelig som før. Oppdater en eventuell separat romserver før du publiserer nettklienten. En eldre server kjenner ikke meldingen `join-krasj`.

Åpne og private rom er adskilt fra Fjordrush. Hver deltaker har en egen simulering av bygda. Serveren tar imot styring, kjører fysikken i 120 Hz og sender stillingen 15 ganger i sekundet. Klienten viser egen kjøring med en gang og korrigerer etter serverens bekreftede inndata. Serveren har en buffer på 24 fysikksteg. Ved korte avbrudd beholder spilleren plassen i 15 sekunder. Bare spilleren selv mottar egne inndata for å gjenskape reprisen. Runder i rom gir ingen innsending til solotopplisten.

Etter `npm run build` tester `node tools/check-krasj-room.mjs` fire nettlesere mot en lokal server med testprofiler. Bruk `PLAYERS=2 QUICK_PLAY=1 node tools/check-krasj-room.mjs` for å teste automatisk matching. Begge testene krever Chrome og bruker en midlertidig database i minnet.

## Fjordrush

`npm start` og `npm run dev` tilbyr spillrom på `/ws/rush`. Åpne [Fjordrush lokalt](http://127.0.0.1:4173/fjordrush.html) i to vinduer for å teste. På et betrodd lokalnett kan du kjøre `HOST=0.0.0.0 DB_PATH=:memory: npm start` etter bygging. Åpne siden via maskinens lokale IP-adresse på port 4173 før du kopierer romlenken. Da kan andre på nettverket nå spillet og API-et.

Hvert rom tilhører én Node-prosess. Serveren oppdaterer løpet 60 ganger i sekundet og sender løpstilstanden 15 ganger i sekundet. Hver oppdatering kjører to fysikksteg på 1/120 sekund med samme skimotor som i Frikjøring. Serveren beregner målpasseringen mellom stegene. Rom og seiersrekker ligger i minnet, separat fra topplistene for solospill. Ved brudd har samme fane 15 sekunder på å koble til igjen. En omstart avslutter løpene.

Klienten nummererer styringen med `seq`. Serveren svarer bare avsenderen med en egen `ack`-melding før hver løpstilstand, med fysikksteget der hvert nummer først ble brukt. Klienten kjører da egen skiløper med samme simulering uten ventetid og retter seg etter serveren ved hver tilstand. De andre løperne vises som før. Serveren bestemmer fortsatt posisjoner, kollisjoner og resultater. Eldre klienter og eldre servere virker sammen med nye i begge retninger, så rekkefølgen ved oppdatering spiller ingen rolle. `?netDebug=1` viser ventetid, ubekreftet styring og siste korreksjon. `node tools/rush-netsim.mjs` måler responstid og avvik med simulert ventetid, variasjon og pakketap.

Åpne løp og private rom krever profil med bekreftet e-post, også med invitasjon. På delt skjerm trenger bare spiller 1 bekreftet profil. Spiller 2 er en lokal gjest. Etter et lokalt bygg tester `node tools/check-rush-profile.mjs` registrering og felles start med to nettlesere.

Åpent løp fyller ventende rom med inntil 12 spillere. Verten starter når minst to er klare. Hvis verten kobler fra, overtar neste tilkoblede spiller. Etter 20 sekunder uten aktivitet fra verten overtar neste klare spiller hvis noen venter. Private rom starter automatisk når to er klare. Spillerne må melde seg på neste løp på nytt.

Pålogget og I løp gjelder tilkoblede spillere på rominstansen. Dags- og uketall teller unike profiler ved løpsstart etter norsk tid. Lagringen bruker én post med ukentlige pseudonymer og siste startdato. Lokalt brukes SQLite, i Vercel-produksjon brukes den eksisterende private Blob-lagringen når den er konfigurert. Frittstående romserver teller i minnet til omstart. Aktiviteten kan ligge opptil 30 sekunder etter på andre instanser. Ingen historiske løp importeres.

Ved innmelding sender rommet en tilfeldig utfordring. Spilleren bruker sin vanlige spillerkode kun mot spillets eget `POST /api/profile`. Tjenesten leser profilen og signerer utfordringen, en avledet ID, profilnavnet og det validerte aktive antrekket med Ed25519. Rommet godtar svaret én gang på samme forbindelse innen 15 sekunder. Romserveren henter offentlig nøkkel fra `/api/profile?rush=key` på første adresse i `RUSH_ORIGINS`. Den private nøkkelen ligger i spillets private lager. Start romserveren på nytt ved nøkkelbytte.

### Fjordrush på Vercel

Sett `RUSH_BETA=1` kun i produksjon og bygg på nytt for å åpne Fjordrush og flerspiller i Krasj på lommehopp.com. Klienten og funksjonen bruker `/api/rush`. Ved egen installasjon må du tilpasse tillatte adresser i `api/rush.mjs`. Fjern variabelen og bygg på nytt for å stenge nettspill.

Bruk en tilgangsbeskyttet Preview med Fluid Compute. Sett `RUSH_PREVIEW=1` både ved bygg og kjøring for å teste spillklienten mot `/api/rush`. Bruk eget testlager for profiler og sett `RUSH_PUBLIC_KEY` til testmiljøets offentlige PEM-nøkkel kodet som base64 hvis nøkkeladressen krever tilgang. Bruk aldri produksjonshemmeligheter i forhåndsvisninger. Vercels unike utrullingsadresse er tillatt som opphav. Ved test med ekstern klient må du angi dens eksakte opphav i `RUSH_ORIGINS`.

[WebSocket-forbindelser på Vercel](https://vercel.com/docs/functions/websockets) kan havne på ulike instanser. I produksjon med privat Blob-lager, `LH_SUPABASE_URL` og en servernøkkel av typen `sb_secret_` deler de kø, invitasjoner og rom via en privat, kryptert Supabase Realtime-kanal. Én instans eier simuleringen og fornyer en kort reservasjon i Blob. Spilltilstanden ligger i minnet og går tapt hvis eierprosessen stopper. Uten denne konfigurasjonen eller med `RUSH_SHARED=0` har hver instans egne rom. Da kan invitasjoner og gjenoppkobling på tvers av instanser feile.

### Trafikk og kostnader

Rommet sender 15 posisjonsoppdateringer per sekund. Klienten beholder opptil seks oppdateringer og tilpasser visningen etter variasjon i nettverket med en målforsinkelse på 80–130 ms. En mellomserver videresender første styrekommando uten fast ventetid og samler deretter kommandoer med minst 35 ms mellom sendingene.

- Serveren bekrefter spilleren før den kobler til felleskanalen. Den beregner posisjoner og resultat selv. Bare gyldige styrekommandoer går videre. Ny tilkobling bytter spillerens engangskode.
- Hver prosess tillater inntil 240 samtidige forbindelser og 36 fra samme IP-adresse eller IPv6-nett (/64). Den begrenser nye tilkoblinger, innmeldinger og statistikkoppslag separat. En spiller kan sende meldinger på opptil 1 KiB, i snitt 15 per sekund med rom for korte topper. Etter fem minutter uten aktivitet i lobbyen frigjøres plassen.
- Lobbyvisninger deler oppslag i 10 sekunder for rom og 30 sekunder for deltakere. Bare serverprosesser bruker Realtime. Antall mottakende instanser påvirker [meldingsforbruket](https://supabase.com/docs/guides/realtime/quotas). Verken løpsoppdateringer eller videoklipp skrives til Blob.
- Lommehopp har en egen regel i Vercel Firewall for `GET /api/rush` med 120 forespørsler per IP-adresse per minutt. Ved egen installasjon må regelen settes opp separat. POST-regelen dekker ikke åpning av WebSocket. Prosessgrensene alene setter ingen øvre pris. Bruk [Vercel Spend Management](https://vercel.com/docs/spend-management) for prosjektvarsler og eventuell automatisk pause. En prosjektpause rammer også solospillet. Kontroller [Supabase Spend Cap](https://supabase.com/docs/guides/platform/spend-cap) og hvilke tjenester den dekker.

### Egen romserver

Bruk én vedvarende Node.js 24-prosess når selve spillet ligger på en statisk vert eller Vercel. [Romserveren](rush-server.mjs) trenger bare spillkoden og pakkene `three` og `ws`. Den bruker ingen database, Blob-nøkkel eller spillerkoder. Bygg klient og romserver fra samme revisjon.

Etter `npm ci` kjører du [belastningstesten](tools/rush-load.mjs) med `node tools/rush-load.mjs`. Den starter en lokal server med en midlertidig signeringsnøkkel uten å opprette ekte spillerprofiler.

Testen åpner et privat rom med 12 WebSocket-klienter i sanntid, kobler én fra og til igjen og sammenligner alle resultatlistene. Den rapporterer målgang, datamengde og tidsrom mellom oppdateringene. Det planlagte avbruddet er utelatt fra intervallene. Et løp varer i opptil to minutter.

På en egen maskin kan du kjøre [Docker-bildet](Dockerfile.rush) bak en lokal HTTPS-proxy.

```sh
docker build -f Dockerfile.rush -t lommehopp-rush .
docker run -d --name fjordrush --restart unless-stopped --read-only \
  -p 127.0.0.1:4174:4174 \
  -e RUSH_ORIGINS=https://lommehopp.com,https://www.lommehopp.com \
  lommehopp-rush
```

- `RUSH_ORIGINS` er påkrevd på den separate romserveren. Oppgi spillets eksakte HTTPS-adresser uten avsluttende skråstrek. HTTP er tillatt for lokal testing på loopback. Nettleserens `Origin` må bevares gjennom proxyen. Feltet alene autentiserer ingen spiller.
- `HOST` og `PORT` er som standard `127.0.0.1` og `4174`. Docker-bildet lytter på `0.0.0.0` inne i containeren. `GET /healthz` svarer med `200 ok`. Overvåk helsesjekken og sørg for automatisk omstart hvis prosessen stopper.
- Pek spillvertens DNS-navn på maskinen. La proxyen avslutte TLS, videresende WebSocket-oppgraderinger på `/ws/rush` og tillate langvarige forbindelser. Bruk én instans og unngå nedskalering til null. Serveren tillater opptil 12 plasser per rom, 64 rom og 240 forbindelser. Mål kapasiteten på egen vert før lansering.

Eksempel for Caddy med et eget vertsnavn som du bytter ut med ditt.

```caddyfile
rush.example.org {
    reverse_proxy 127.0.0.1:4174
}
```

### Åpne Fjordrush i det offentlige bygget

1. Kontroller TLS og `https://rush.example.org/healthz`. Bekreft at to nettlesere kan dele en romlenke og fullføre løpet.
2. Sett `VITE_RUSH_URL=wss://rush.example.org/ws/rush` i byggmiljøet når verten virker. Bruk hele adressen uten brukernavn, passord, søkeparametere eller fragment. Ved ekstern romserver og `npm start` må samme verdi være satt ved oppstart for at sidens sikkerhetspolicy skal tillate forbindelsen.
3. Bygg på nytt med `npm run build -- --mode public`. Uten `VITE_RUSH_URL`, aktiv Vercel-drift eller forhåndsvisning står Fjordrush som «Kommer snart» og `fjordrush.html` utelates. Bygget validerer adressen, men sjekker ikke tilgjengeligheten. Fjern variabelen og bygg på nytt for å stenge modusen. Triksparken og Vannsklie er uavhengige av denne innstillingen.

## Vercel

1. Importer GitHub-prosjektet med Vite, Node.js 24.x, byggkommando `npm run build -- --mode public` og utmappe `dist`. [vercel.json](vercel.json) sender spillsiden, topplisten og delingslenkene til [Node-funksjonen](api/game.mjs). Resten av filene leveres direkte fra Vercel.
2. Koble til en **privat** Vercel Blob i produksjon, helst i Stockholm (`arn1`). Tilkoblingen setter `BLOB_READ_WRITE_TOKEN` på serveren. Hold tokenet utenfor Git og klientbygget. Ikke sett `DB_PATH`. Kjør en ny utrulling når du endrer miljøet.
3. Bruk separat lagring til forhåndsvisninger hvis du vil teste topplisten der. Uten lagring på Vercel returnerer resultattjenesten 503. Lokalt bruker `npm run dev` en midlertidig SQLite-database.
4. Kontroller `/api/scores?period=day`, del en fullført runde og sjekk at lenken og PNG-bildet fungerer i et nytt nettleservindu.

[Blob-lagringen](blob-boards.mjs) leser eldre data under `lommehopp/v1/`. Nye resultater og kontrollinformasjon ligger privat under `lommehopp/v1/integrity/`. Første endring på hver liste tar med gamle resultater uten å overskrive originalen. ETag beskytter samtidige oppdateringer. Ved høy trafikk bør en følge med på dokumentstørrelse og ventetid og vurdere en database. Bruk en egen privat butikk per miljø.

I produksjon har Vercel Firewall en felles grense på 60 POST-forespørsler til `/api/` per IP per minutt. Opprett tilsvarende regel på egen vert. Følg med på delte nettverk ved arrangementer.

## Egen server

1. Bygg som over. Kopier `dist/`, `cards/`, `server.mjs`, `rooms.mjs`, `dates.mjs`, `rush-stats.mjs`, `rush-auth.mjs`, `rush-url.mjs`, `blob-boards.mjs`, `vault.mjs`, `integrity.mjs`, `fall-score.mjs`, `rig-data.json`, `package.json` og hele `src/` fra samme bygg til serveren, med mappestrukturen intakt. Hold databasen utenfor byggmappen og utenfor kataloger som erstattes ved ny utrulling.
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

Ingen spiller trenger konto. Nettleseren lager en tilfeldig 256-bits spillerkode og lagrer den lokalt. Ved første gyldige innsending knytter serveren navnet til en HMAC av koden. Gamle resultater kan ikke bevise hvem som brukte et navn tidligere. Spillere kan overføre koden via pokalen og «Endre navn». Den som har koden har tilgang til navnet. Ikke logg forespørselshoder, spillerkoder eller moderatornøkler.

1. Ved start sender klienten `POST /api/ticket` med `sport`, eventuell `seed`, JSON-feltene `name`, `model` og `start`, samt spillerkoden i `Authorization: Bearer <kode>`.
2. Bruk samme autorisasjon og `X-Run-Ticket` med den signerte billetten på `POST /api/scores`. Billetten varer i 30 minutter. Samme tur i frikjøring kan telle én gang på hver av tur- og fallistene med identisk styring og varighet. Et nytt forsøk krever ny billett.
3. Serveren simulerer runden. Avvik i spilletid, styrefrekvens eller regelmessighet kan gi `pending: true`. Resultatet venter da på manuell godkjenning. Slike signaler kan slå feil og avslører ikke alle former for automatisering.
4. For tilgang til `/admin.html` genererer du en privat, tilfeldig moderatornøkkel med `openssl rand -hex 32`. Oppbevar nøkkelen i en passordbehandler. Sett miljøvariabelen `LOMMEHOPP_ADMIN_HASH` til SHA-256 av nøkkelen som tekst uten linjeskift, kodet i små heksadesimale tegn. Uten variabelen er panelet stengt. Bruk HTTPS. Moderatorøkten utløper etter én time. Roter variabelen og rull ut på nytt for å oppheve eksisterende økter.
5. Velg liste og «Til kontroll». I Triksparken og Vannsklie viser panelet detaljer om hoppene eller portene. I de andre grenene kan du se reprisen i egen fane. Godkjenn eller skjul resultatet. Skjulte resultater kan gjenopprettes. Topplisteindeksen beholder dagsbeste og saker til kontroll. Etter sju dager komprimeres eldre ordinære resultater i indeksen. Hvert gyldig forsøk arkiveres separat under sesongens private `results/` med komprimerte styredata og opprinnelig kvittering. Arkivet har ingen automatisk utløpsdato. Modererte og uavklarte saker beholdes. Eldre resultater mangler repriser. Offentlige svar utelater styredata, koder og saksinformasjon.

## Konkurranseregler og data

- `GET /api/scores?period=day`, `week` eller `all` viser opptil 100 navn med lavest tid i millisekunder. Nytt døgn begynner ved midnatt i Oslo. Ny uke begynner mandag.
- `POST /api/scores` tar JSON, for eksempel `{"name":"Ravn","start":0,"inputs":[]}`. Hver endring i `inputs` er `[steg,retning]`, der steg telles fra null ved 120 Hz i interne tidsenheter. Retningen er sideveis len (−1, 0, 1) pluss fire ganger trim (−1 senk, 0 slipp, 1 løft). Legg til 16 for et lite hopp i dette steget. Neste steg bruker samme retning uten hopp. Serveren beregner løpet på nytt. Svaret inneholder `name`, tiden `ms` for det innsendte løpet og `rank` for navnets beste tid gjennom tidene. Ved lik tid deles plasseringen.
- Hoppbakken bruker `/api/scores?sport=jump&scoring=points`. Feltet `ms` inneholder tideler av poeng. `details` gir centimeter, lengdepoeng, stil, vind og dommerkarakterer. Poengverdiene er i tideler. Uten `scoring` beholdes den eldre protokollen med centimeter for lengdearkivet.
- `GET /api/scores?scoring=fall` henter beste fall på tvers av grener. Ved POST tar du med `sport`, eventuelt `seed` og `ticks`, samt `model` og styredata. Serveren beregner hele fallpoeng ved å simulere kroppen og deformasjonen av snøen. `details.speed` angis i tidels km/t. Nye fall har også `heightCm` (maksimal høyde), `airCm` (samlet vannrett svevlengde) og `airBonus` (hele poeng før multiplikasjon). Serveren beregner alle tre. Kjør `node tools/rig-data.mjs` dersom GLB-modellenes ledd endres.
- Bruk `POST /api/scores?sport=jump&scoring=points` med samme JSON som over. `start` er nå et heltall fra −9 til 9. `inputs` styrer skivinkelen med −1, 0 eller 1. Verdien 2 betyr sats i ett steg, og kan gis høyst én gang. Deretter går styringen til 0 hvis ingen ny verdi er oppgitt. Serveren godkjenner bare hopp med gyldig landing og beregner selv lengden, stilen og vindkompensasjonen.
- Frikjøring bruker `/?fri` eller `/?fri=123456`. Bruk `GET /api/scores?sport=tur&seed=123456&period=day` for dagens resultater, eller bytt til `week` eller `all`. Bruk `POST /api/scores?sport=tur&seed=123456` for å registrere en tur. Styredata er like som for Fjellside. Ta med heltallet `ticks` for antall simulerte steg til stopp, fall eller ti minutter. Maksverdien ligger i `src/wild.js`. Grensen for forespørsler er 2 MiB for lange turer og 128 KiB ellers. Serveren gjenskaper fjellet og kjører turen på nytt. Feltet `ms` inneholder her poeng. Tabellene `free_runs` og `free_cards` opprettes automatisk og skiller fjellkodene.
- `GET /api/scores?sport=tur&scope=all&period=week` samler beste resultat per navn på tvers av fjell i sesongen med dagens regler. Legg til `&scoring=distance` for lengste landede hopp i centimeter. Hver rad har fjellkoden i `seed`. Feltet `players` teller alle med tellende resultat i valgt periode før listen begrenses til 100. Innsending krever fortsatt én bestemt fjellkode.
- Triksparken bruker `/api/ticket?sport=park` og `/api/scores?sport=park`. Oppgi `start: 0`, antall steg i `ticks` og endringer i `inputs` som `[steg, maske]` ved 120 Hz. Summer verdiene 1 for forlengs, 2 for baklengs, 4 for venstre, 8 for høyre og 16 for sats. Masken gjelder til neste endring. Serveren gjenskaper alle tre hopp og returnerer hele poeng i `ms` og hvert hopp i `details.results`. Feltet `spins` teller hele og halve skruer med fortegn. `backwards` viser om hopperen landet baklengs. `switchBonus` er prosenttillegget for et stødig eller perfekt triks landet baklengs. Kjør `node tools/check-park.mjs` etter bygging for å teste fra modusvalg til alle tre topplistene i Chrome med en midlertidig database.
- Vannsklie bruker `/api/ticket?sport=pond` og `/api/scores?sport=pond`. Send `start: 0`, antall steg i `ticks` og endringer i `inputs` som `[steg, maske]` ved 120 Hz. Summer 1 for å gå i hockey på snø eller senke skituppen på vann, 2 for å heve den, 4 for venstre og 8 for høyre. Masken gjelder til neste endring. Serveren spiller runden til mål eller til fallet i vannet er ferdig. Svaret gir hele poeng i `ms`, porter i `details.results`, antall treff i `details.hits` og målgang i `details.success`. Feltene `distance` og `perfect` i `details` måles i spillenheter på 8 cm. Bruk `period=day`, `week` eller `all` for topp 100. Dagens runder telles i `rounds.pond` når første resultat er registrert.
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
