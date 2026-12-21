# Lommehopp · spillguide og teknikk

[Spill Lommehopp](https://lommehopp.com/) · [Kom i gang lokalt](../README.md#run-locally) · [Server og topplister](../SERVER.md)

Fire solokonkurranser for en liten skihopper. Jakt på tid i Granskaret, sett bakkerekord i Hagehoppet K3, samle poeng i Frikjøring eller land tre triks i Triksparken. Granskaret er en fritt utformet spillbane på 33,6 meter, uten geografisk oppmåling. Modellen tar utgangspunkt i en framoverlent lekehoppfigur med gummikropp og én bred metallski.

## Spill

I Fjellside og Frikjøring velger du først hvor du vil starte. Trykk «Slipp hopperen» for å starte nedtellingen. Tidtakingen begynner på «Kjør!». Ved nytt forsøk kan du velge startsted på nytt.

En moderne ski måler 21,2 cm fra bakkant til tupp. En gul linjal på 30 cm og en kongle viser størrelsen ved start. I Granskaret er 33,6 m avstanden langs bakkens vannrette akse. Kjørt strekning varierer med linjen. Fjellside og Frikjøring vises i fast halv fart. I hoppbakken fortsetter tilløpet i samme tempo over kanten. Saktefilm før mål, ved landing og fall styres automatisk. Tiden måler hvor lang tid hopperen bruker i simuleringen.

Hagehoppet har et 2,11 m langt vannrett tilløp fra øverste kant av konstruksjonen til hoppkanten, med rundt 1,16 m høydeforskjell. Startbommen bestemmer hvor mye av dette du bruker. Trelistene styrer leken i en håndformet renne. En spade, støvelavtrykk og målebånd langs nedslagsfeltet viser at banen er laget i menneskestørrelse for en liten leke.

Du trenger en nettleser med WebGPU eller WebGL 2. Spillet bruker Three.js WebGPURenderer (NodeMaterials/TSL, r187) og faller automatisk tilbake til WebGL 2-backend når WebGPU mangler. Bruk en av lenkene til spillet eller [kjør en lokal kopi](../README.md#run-locally). Valgfritt: `?renderer=webgpu`, `?renderer=webgl` eller `?renderer=auto`. Eksperimentelt: `?reversedDepth=1` (bedre dybdepresisjon), `?gpuStamp=1` (GPU-tidsstempler for målinger). Se [three-r187-adoption.md](./three-r187-adoption.md).

| Handling | Tastatur | Berøring eller mus |
| --- | --- | --- |
| Flytt startstedet | ← og → | Dra i snøen, bruk måleren eller pilene |
| Slipp | Mellomrom | Slipp hopperen |
| Len hopperen | ← og → eller A og D | Trykk på venstre eller høyre halvdel av skjermen |
| Skitupp i svev | ↑ senker og ↓ løfter | Hold Hopp for å løfte, dra opp for å senke. I Hoppbakken bruker du Løft og Senk. |
| Bytt modus | Esc før start, deretter Tab og Enter | Åpne menyen med tre streker før start eller i pausen |
| Lys og grafikk | G før start eller i pausen | Meny → Innstillinger |
| Bytt mellom Auto, Drone, Action og Følge i reprise | C | Kameraknappen |
| Kameravstand i fjellsiden | C | Kamera i pausemenyen |
| Fartsuskarphet | M | Fartsuskarphet i pausemenyen |
| Pause | Esc | Pauseknappen |
| Fotomodus | F i pausen. Dra eller bruk piltastene, zoom med rullehjulet | Velg Fotomodus i pausen. Dra for å rotere og klyp for å zoome |
| Avbryt krasjkamera, film eller reprise | Mellomrom eller Esc | Hopp over eller Avslutt reprise |
| Musikk i Frikjøring | B | Musikk i pausemenyen |
| Tilbake til start | R | Rund pil øverst |
| Nytt forsøk med justerbar startposisjon | Mellomrom i resultatmenyen | Nytt forsøk |
| Lite hopp med snøkontakt | Mellomrom i Fjellside og Frikjøring | Trykk på Hopp ved høyrepilen |
| Film etter turen | K | Høydepunkter |
| Reprise og krasjkamera | P for runden, F for et fall | Reprise eller Se fallet |
| Hjelp og hurtigtaster | H ved start | Spørsmålstegnet |
| Vær og grafikk | G ved start eller i pause | Skyvebryterne |
| Toppliste | T ved start eller etter runden | Pokalen |
| Deling | D for et gyldig resultat | Del tid, Del hopp eller Del tur |

**Målgang i Granskaret.** Tidtakeren blir større i saktefilm de siste 88 cm og låses i målporten. Etter streken dreier skien på tvers i en automatisk bremsesladd. Sporet, den løse snøen, lyden og farten følger samme bevegelse i reprise. Utløpet flater ut utenfor konkurranseområdet. Fjellside og Frikjøring kjører fast i halv fart. Resultatene vises ved siden av hopperen, eller under på smale skjermer. Velg Nytt forsøk, flytt hopperen og trykk mellomrom for å slippe igjen.

Kameraet går en runde rundt hopperen på omtrent 44 sekunder mens resultatet står fast. Med redusert bevegelse i systeminnstillingene står kameraet stille.

**Fall.** Ved treff brukes anslagshastighet, bevegelsesretning og underlag for lyd og reaksjon. Rop kan slås av separat i pausemenyen. Styrken er et spilluttrykk for støtet. Stemmeopptakene er fra [HaelDB](https://opengameart.org/content/male-gruntyelling-sounds) og kontaktene i snøen er hentet fra [Craig Smith](https://freesound.org/people/craigsmith/sounds/675895/), [Elements-Library](https://freesound.org/people/Elements-Library/sounds/683786/) og [bajko](https://freesound.org/people/bajko/sounds/378058/). Opptakene er utgitt under CC0. Kropp, ski, skare og glidning bruker ulike utsnitt, filtrert etter treffet og snøens tilstand. Se også [public/NOTICE.txt](../public/NOTICE.txt).

### Fjellside

Starten heller omtrent 38°. Begge flaggene er synlige før slipp. Prøv å slippe fra midten uten å styre. Prøv så 32 cm til venstre gjennom den isete renna eller 48 cm til høyre over skulderen. Bruk korte trykk. I svev styrer ← og → rullingen. ↑ og ↓ endrer skivinkelen. En skjev landing koster fart. Flytt deretter startstedet mot venstre. Hold utkikk etter blanke blå isflater og løssnø langs kantene. Vekten på skikanten gir mindre kontroll på is. Kuler og skrenter gir naturlige svev. Mellomrom gir et ekstra lite sprett fra bakken. For en rask demonstrasjon av krasjkameraet kan du sette startstedet 40 cm til høyre for midten og slippe uten å styre. Etter et hardt treff løsner skien. «Se fallet» starter like før treffet. «Reprise» viser hele forsøket.

### Frikjøring

Velg [dagens fjell](https://lommehopp.com/?fri) eller prøv [Ravnhøa](https://lommehopp.com/?fri=123456). **Meny → Nytt fjell** bytter fjellkode. Mellomrom etter turen lar deg plassere hopperen på samme fjell igjen. Når du deler et resultat, får vennene dine samme fjell og poengsummen å slå.

Fjellsiden bygges fortløpende i alle retninger. Det er ingen målport. Hele turen går over tregrensen. Fjellkoden bestemmer snøforhold, steiner, helling og bratte fjellhyller. Du kan styre rundt klippene eller hoppe fra dem. Tidsgrensen er ti minutter aktiv kjøring ved halv fart. Pause, film og reprise bruker ingen tid. «Avslutt tur» i pausemenyen beholder poengene.

- Skjær vekselvis mot venstre og høyre. En sving med tilstrekkelig belastning og sideveis forflytning gir 50 grunnpoeng.
- Kjør tett på steiner for opptil 95 grunnpoeng. Jo lenger du hopper og jo bedre skien treffer helningen, desto mer får du for landingen.
- Du har omtrent 1,53 sekunder på skjermen til å følge opp med et nytt trekk. Bonusen stiger med 25 prosentpoeng per trekk til du får dobbelt. Turer med poeng registreres automatisk etter fall, frivillig stopp eller ved tidsgrensen. Tidligere utfordringer under `/fri/` beholder den gamle løypa, målbonusen og en egen toppliste.
- Hver fjellkode har egen toppliste. Høyfjellsversjonen har egne rekorder fordi terrenget er endret. Dagens fjell skifter ved midnatt i Oslo. Gamle fjell er tilgjengelige gjennom lenkene.

**Løssnø.** Med hodetelefoner kan du høre skredet komme bakfra eller fra siden. Når snøen nærmer seg, blir rumlingen kraftigere og kornene tydeligere. Slipp styretasten når «Løssnø · Rett opp» vises. På Ravnhøa (123456) kan du starte midt på, vente omtrent ett sekund og holde høyre for å kjenne hvordan en lang sving belaster skikanten.

**Høydepunkter.** Etter hvert forsøk velges utsnitt fra den faktiske kjøringen, blant annet svev, passeringer, nærbilder av skikanten, løssnø og avslutningen. Trykk K eller velg Høydepunkter. Når filmen er ferdig, kan du lagre den som MP4 eller WebM i nettlesere med støtte for opptak. «Del film» vises ved støtte for fildeling. Opptaket bruker spillets lydmiks og gjøres lokalt uten mikrofon eller opplasting. Lagring fungerer også med spillet dempet, da uten lyd.

**Musikk i Frikjøring.** Under «Låt i bakken» kan du velge «Fjord Ascent», «Fjord Breakbeat» eller en av de to versjonene av «Half-Down the Slope». «Automatisk» veksler mellom alle fire. Låten gjentas hvis turen varer lenger enn musikken. Når et løssnøskred nærmer seg, dempes musikken gradvis med opptil 15 dB. Den kommer rolig tilbake når snøen stanser eller du kjører fra den. B eller pausemenyen slår musikken av og på uavhengig av effektene. Hovedlyden styrer begge.

### Dagslys og måneskinn

Prøv [dagslys](https://lommehopp.com/?dag) og [natt](https://lommehopp.com/?natt) med samme startsted. Du kan også velge [natthopp](https://lommehopp.com/?hopp&natt). Måneknappen lyser når natt er valgt. Valget huskes på enheten. I de åpne partiene får du plass til lange svinger. Legg vekten over på den andre kanten i god tid før skogen. Hodelykta er festet på hodet og følger også et fall. Lysvalget endrer bare det visuelle. Dag og natt har felles toppliste for hver gren.

### Vær og grafikk

Velg **Meny → Innstillinger** før start eller bruk tannhjulet i pausen. I menyen finner du også topplisten, nattkjøring, lyd og hjelp. Valgene lagres lokalt på tvers av konkurransene. Prøv [morgen](https://lommehopp.com/?vaer=morgen&grafikk=ultra), [vintersol](https://lommehopp.com/?vaer=sol), [overskyet](https://lommehopp.com/?vaer=skyet), [snøvær](https://lommehopp.com/?vaer=sno), [blåtime](https://lommehopp.com/?hopp&vaer=blaatime) og [polarnatt](https://lommehopp.com/?natt&grafikk=ultra). Skyer, snø og nordlys beveger seg. Tidspunktet er fast for hvert valg. «Polarnatt» er navnet på spillets nattstemning ved måneskinn. Stedet som brukes i himmelberegningen ligger sør for polarsirkelen.

| Profil | Bilde | Solskygger | Lys i luft | Kamerafilter |
| --- | --- | --- | --- | --- |
| Ytelse | Opptil 1,6 megapiksler | 1024² | Enkel dis og partikler | Valgfri fartsuskarphet |
| Kvalitet | Opptil 3,1 megapiksler | 2048², 1536² på små skjermer | 9 prøver langs synsstrålen | Dybdeskarphet, eksponering og kontaktskygger |
| Ultra | Opptil 5,6 megapiksler | 3072² | 18 prøver langs synsstrålen | Flere prøver for skygger og uskarphet, tettere snødrev |

Spillet foreslår Ytelse på små skjermer og enheter med opptil fire rapporterte prosessorkjerner. Ellers starter det med Kvalitet. Ved lav bildefrekvens reduseres oppløsningen trinnvis innenfor valgt profil. Spillet øker den igjen når kapasiteten tillater det. På små skjermer brukes færre trekanter i terreng og skog i alle tre profiler.

Grafikken påvirker sikt og lesbarhet. Konkurransefysikken og serverens kontroll av resultatene er felles. Kjør `node tools/graphics-check.mjs` med lokalt spill, utviklingsavhengigheter og Chrome for å teste menyen, pause og lagring i begge grener.

#### Fra kildene til spillet

- [Vannoptikk](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/water.glsl) og [Alpine Valley](https://github.com/gokayfem/glsl-studies/blob/main/showcases/examples/example-alpine-valley.glsl) ligger til grunn for fjorden i `makeFjordMaterial` (`src/alpine-materials.js`, TSL). Kameraets vinkel styrer hvor mye himmellys vannet reflekterer. Ved oppstart blir fjellsidene projisert fra et speilet øyepunkt til et lite kart med normaler, snødekke og avstand til land. Vindkrusninger forskyver refleksjonen og tones ned med avstanden. Lys og vær kan endres uten at fjellene må tegnes to ganger.
- Horisonten i Frikjøring er inspirert av [terrengstudiene 01, 28, 29, 30 og 51](https://github.com/gokayfem/glsl-studies#terrain). `src/alpine.js` former botner, skavler og ur langs fjorden. Kystmaterialet i `src/alpine-materials.js` (`makeCoastMaterial`) bruker helning, høyde og le til å fordele snø og bart fjell, og anslår lav tåke over både land og vann i ett lag. I kulde vises en smal, ujevn isrand langs land. Dette er visuelle tilnærminger uten innvirkning på løypa.
- [Kamera og tynn linse](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/camera.glsl) gir grunnlaget for blender og fokus i lukkerpasset i `src/lens.js` (`shutterFragment`, med `src/gpu/miniature.js` og `src/gpu/focus-detail.js`). Kameraet fokuserer på figuren, åpner blenderen ved fall og i reprise og skiller figurens bevegelse fra terrengets. Lysmåleren i `src/lens.js` (`meterFragment`) tilpasser eksponeringen med 35 lysmålinger og en tidsforsinkelse.
- [Lys i volum](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/volume.glsl) er tilpasset i `src/lens.js` (`shaftsFragment`). Solstråler og lyktekjeglen bruker spillets skyggekart. Et høydekart samler dis i søkk. Kontrast ved kontakt beregnes fra dybdebildet, og draktfargen gir et lokalt fargestikk i snøen.
- [Nordlys](https://github.com/gokayfem/glsl-studies/blob/main/volumes/lib/13_auroral_curtain.glsl) er forenklet til to bevegelige folder på himmelkulen. [Bark](https://github.com/gokayfem/glsl-studies/blob/main/plants/lib/13_pine_bark_plates.glsl), [nåler](https://github.com/gokayfem/glsl-studies/blob/main/leaves/lib/09_pine_fascicle.glsl) og [kongler](https://github.com/gokayfem/glsl-studies/blob/main/plants/lib/03_pine_cone_opening_with_scale_angle.glsl) ligger til grunn for tekstur og geometri i `forest.js` og `undergrowth.js`. Småstein, gras, døde greiner, istapper og harespor er visuelle detaljer.
- [Riper i stål](https://github.com/gokayfem/glsl-studies/blob/main/wear/lib/01_directional_scuff_scratches.glsl) er tilpasset metallskien i skimaterialet i `src/jumper.js` (`finish`, med `src/toy-finish.js`). Lokalt snøbelegg bygger på de siste kontaktprøvene. Refleksjonene anslår nærmeste trekroner og himmellys. Glans og rim gir inntrykk av fukt og smelting uten termisk simulering.
- `src/gpu/snow-surface.js` (brukt av `src/alpine-materials.js` og Fjordrush) skiller vindpakket skare, løs pudder, våt glans og is med ulik kornstruktur og lysspredning. `spray.js` lager snøvirvler. De største klumpene i `granules.js` spretter og ruller langs terrenget. Linsesprut følger støt, fall og nedbør. Spredning i snø, linsedråper og partikkelbevegelse er sanntidstilnærminger.

### Hoppbakke

Velg [Hoppbakke](https://lommehopp.com/?hopp) i menyen. Velg en av 19 startbommer og slipp med mellomrom. Høyere nummer gir større fart. Følg med på hoppkanten. Trykk én gang til på mellomrom eller «Sats» like før kanten. Du ser hvor godt du traff etter trykket.

Bruk ↓ eller ← for å løfte tuppen og ↑ eller → for å senke den. Måleren viser vinkel mot fartsretningen. Slipp tasten når måleren viser omtrent 15°. Skien følger da svevbanen med samme angrepsvinkel. Du kan fortsatt finjustere. Unngå et stort utslag rett før landing. Sikt på 10 cm før kanten. Da strekker hopperen seg gradvis mens bakskien fortsatt har støtte. En veldig sen sats gir mindre tid til frasparket. Start gjerne på bom 10 for å øve. Alle har tilgang til alle bommer. Det gis ingen kompensasjon for lavere bom. Bare stående hopp teller. Lengden er den vannrette avstanden fra kanten til første snøkontakt. Rød strek markerer 3 m.

Vindpilen viser hvor det blåser, med styrke i m/s. Opp er medvind og ned er motvind. Før sats ser du vinden ved hoppkanten. I svevet ser du vinden der du er. Den påvirker løft, luftmotstand og sideveis avdrift. Vinden på hvert punkt er lik for alle.

**Hoppoeng** er summen av lengde, stil og vind. Resultatet låses ved landing mens hopperen fortsetter ned unnarennet og bremser. Først vises lengdepoengene, deretter dommerkarakterene, stilpoengene og vinden. Til slutt telles summen opp. Med redusert bevegelse vises alt med én gang.

- Ved K-punktet på 3,00 m får du 60 lengdepoeng. Hver centimeter over eller under gir 0,3 poeng i tillegg eller trekk.
- Fem simulerte dommere gir opptil 20 poeng hver. De vektlegger sats, stødig svev nær 15° og myk landing litt ulikt. Høyeste og laveste karakter strykes. Tre tellende karakterer gir opptil 60 stilpoeng.
- Vinden måles langs bakken for hvert tidssteg i svevet. Motvind gir 1,8 poeng i trekk per m/s og medvind gir 2,4 i tillegg, vektet etter tiden i hver vind. Sidevind påvirker flygingen.
- Poengmodellen bygger på [FIS’ forklaring av hoppresultater](https://medias4.fis-ski.com/pdf/2026/JP/3190/2026JP3190SLRF.pdf). Lengde- og vindfaktorene er egne spillverdier for Hagehoppet. Eldre rekorder ligger i Lengdearkiv. Gamle lengdeutfordringer virker fortsatt.

### Triksparken

I [Triksparken](https://lommehopp.com/triksparken.html) hopper du automatisk tre ganger. Trykk **Sats** eller mellomrom de siste 0,35 sekundene før hver kant for ekstra svevtid. Hold ↑ eller ↓ i lufta for en salto og ← eller → for en skru. På mobilen bruker du pilknappene. Prøv begge bevegelsene samtidig på siste hopp og slipp når poengfeltet blir grønt.

En hel salto gir 500 poeng og en hel skru gir 350. Kombinasjonen gir 250 ekstra. Et nytt triks etter et tidligere landet triks gir 150 i variasjonsbonus. En perfekt landing gir 25 % ekstra, en stødig landing gir full poengsum og en ustø landing gir 60 %. Land tre triks på rad for å gange poengene på andre hopp med 1,5 og på tredje med 2. Et fall eller et rett hopp bryter serien.

Land en baklengs salto, en skru til venstre og til slutt en forlengs salto med skru til høyre. Med tre perfekte landinger får du **625 + 938 + 3 125 = 4 688 poeng**. [Topplisten](https://lommehopp.com/triksparken.html#toppliste) viser de 100 beste for dagen, uka og alle tider.

### Beste fall

Trykk på pokalen og velg **Beste fall**. Fjellside, Hoppbakke og Frikjøring konkurrerer på samme liste. Et fysisk fall kan gi poeng selv om hoppet eller løpet ble underkjent. I frikjøring beholder du også de vanlige turpoengene.

Krasjkameraet viser fallpoeng, støthastighet, rotasjon og fallengde mens fallet pågår. I reprisen følger telleren fallet på nytt.

**Luftbonus** gir ett poeng per centimeter på det høyeste og et halvt poeng per vannrette centimeter i lufta etter krasjet. Vi måler avstanden fra det laveste punktet på kroppen til snøen. Skien teller med så lenge den sitter på. Høyden må nå 5 mm og svevet må vare i minst tre fysikksteg. Ved flere sprett bruker vi den største høyden og summerer lengdene. Med 14 cm høyde og 25 cm i lufta får du 27 ekstra poeng før eventuell hodestupsbonus. Eldre resultater beholder poengsummen sin.

Hver centimeter overkroppen beveger seg gir 0,5 poeng og en hel rotasjon gir 60. Støtet gir 0,3 ganger kvadratet av høyeste støthastighet i km/t. Vi måler farten inn mot underlaget som et mål på styrken på støtet. En løs ski gir ingen ekstra poeng. Når hodet leder det første tydelige kroppstreffet i snøen, ganges grunnpoengene med 1,5 én gang. De første ti simulerte sekundene teller, eller til kroppen ligger stille. «Hopp over» påvirker ikke poengsummen.

### Samlingen

Velg **Skistua** nederst til venstre. Trykk på bokmerket for å lagre en av tre favoritter og **Bruk hopper** for å ta den med til bakken. **Originaler** viser de sju ferdige stilene. Modellene konkurrerer på like vilkår. Målestokken tar utgangspunkt i ca. 21 cm lange ski slik som i Epla-annonsen. Årstallene i menyen beskriver stil og er ikke autentisering eller datering av samleobjektene.

- **Moderne** bygger på [lekehoppideen hos Sunne Leker](https://sunneleker.no/products/skihopper-klassisk-leke-for-barn).
- **Klassiker** har topplue, selebukse og blå ski inspirert av [FINN-bildene](https://www.finn.no/recommerce/forsale/item/478164754).
- **Vintage og Alpinist** bruker gule ski. Hjelm med briller og dyp utforstilling bygger på [Epla](https://www.epla.no/samler/produkter/1085292/) og [en annen utgave med briller](https://www.finn.no/recommerce/forsale/item/475553857).
- **Kobolt, Sølv og Solgul** bruker én ensfarget støpeform med forskjellige skifarger. Inspirasjonen er [blå figur](https://www.finn.no/recommerce/forsale/item/482288597), [grå figur](https://www.finn.no/recommerce/forsale/item/478164710), [grønn figur](https://www.finn.no/recommerce/forsale/item/478629569) og [gul figur](https://www.finn.no/recommerce/forsale/item/464984514). Velg grønn drakt på Sølv for grønn figur på rød ski.

### Valgfri profil

Du kan spille alle fire sologrenene, konkurrere på topplisten og bygge hoppere som gjest. På denne enheten lagres valgene i nettleseren. Hvis lagring er blokkert, varer de bare i fanen.

Velg **Meny → Profil** for å synkronisere utstyr og nye godkjente rekorder. Bekreft e-postadressen med engangskoden før profilen opprettes. Eldre profiler kan bekreftes uten å miste utstyr eller rekorder. I Fjordrush trenger alle nettspillere en egen bekreftet e-postadresse. På delt skjerm trenger bare spiller 1 en profil. Spiller 2 kan være gjest. Kopier den separate spillerkoden og oppbevar den privat. Velg **Hent profil med spillerkode** på en annen enhet. Vi kan ikke gjenopprette en mistet kode. Under **Administrer profil** kan du logge ut eller slette profilen. Offentlige resultater beholdes.

Den første godkjente poengsummen eller tiden gir Nordlys, tre ulike grener gir Midnatt, og tre fullførte dagsmål gir Gull. Dagsmålet skifter ved midnatt norsk tid. Du kan ta dagene i eget tempo. Fargene endrer bare utseendet.

### Konkurranse og deling

Sikre navnet på skiløperen ved å ta vare på spillerkoden etter første registrerte resultat. Åpne pokalen, velg «Endre navn» og «Flytt spiller til en annen enhet». Bruk samme navn og kode på den nye enheten. Hold koden privat. Engangskoden til e-posten kan ikke erstatte spillerkoden.

Etter et stående hopp starter en automatisk reprise når hopperen stopper. Poengene blir stående mens kameraet følger svevet og viser landingen fra snøen. Med redusert bevegelse på enheten starter ingen automatisk reprise. Ved ny personlig rekord blant de tre beste gjennom tidene har hver plass sin egen lyd.

Velg et offentlig navn på skiløperen før første start. Spillet husker navnet i nettleseren. Trykk på pokalen for å endre det. Alle gyldige resultater lagres automatisk. Topp 100 viser beste resultat per navn. Åpne «Spillere i dag» for å se runder per modus. Ved nettfeil prøver spillet å sende resultatet på nytt i opptil 30 minutter fra start. Topplisten har dag, uke og alle tider for hver gren. Deling virker uavhengig av topplisten. «Del tid», «Del hopp» og «Del tur» gir en lenke til samme bakke med en målverdi og et nedlastbart bilde. Kortet bruker den moderne hopperen som felles motiv. Lokale lenker virker på maskinen som kjører serveren. Publisering og lagring beskrives i [SERVER.md](../SERVER.md).

## Teknisk

Alle filstier er relative til prosjektets rotmappe.

- `src/physics.js` kjører 120 faste steg per intern tidsenhet i nettleseren og på serveren. Én lengdeenhet er 8 cm. Én tidsenhet er √0,08 sekunder. Denne skaleringen bevarer tyngdeakselerasjonen på 9,81 m/s². Tid og fart regnes om både for spillet og serveren. Tiden interpoleres ved målstreken. Saktefilm påvirker bare avspillingstakten.
- `src/physics.js` beregner et støtteplan under skien ut fra terrenghøyden i seks punkter. Et søkk kan avlaste midten og en kul kan avlaste endene. Vinkelfeil i nedslaget gir energitap. Seks soner beregner kompresjon, fra tupp til bakkant langs hver side. Dybde, hastighet, kanttrykk og støt påvirker innsynkning og motstand i fjellsiden. Hoppbakken bruker et eget hardt tilløp og innsynkning ut fra støtet i nedslaget.
- `src/strip.js` reserverer ekstra punkter for sporet. Trekantenes kanter følger skien gjennom svingene. Bremsesladden utvider overgangssonen slik at snøflaten ikke brettes.
- `src/rock-snow.js` beregner snødybden ved treff på opptil fire steiner per fall. Skien og kroppen kan presse sammen snø eller rive den løs. Løse klumper følger tyngdekraften og bremses av steinen og bakken. Snøen tilbakestilles ved nytt forsøk. Den harde kollisjonsflaten og poengberegningen er uendret.
- `src/contact.js` tester begge skikanter i 13 posisjoner langs skien. Steinen tilnærmes som en ellipsoide. Treffpunktet og normalen styrer rotasjon, glidning og eventuell løsrivelse.
- `src/sluff.js` modellerer små løssnøskred i bratte partier etter sving og landing. Snømasser og ski utveksler bevegelsesmengde ved kontakt i Fjellside og Frikjøring. Ujevn belastning kan vippe hopperen over, og snøen kan dra ham videre etter fallet. Serveren beregner samme skred når den kontrollerer forsøket. Modellen er tilpasset spillet og er ikke kalibrert mot virkelige skred. Inspirasjon fra [granulær strømning](https://github.com/gokayfem/glsl-studies/blob/main/granular/lib/01_dry_sand_avalanche_and_repose.glsl).
- Luftpasset i `src/lens.js` (`shaftsFragment`) kombinerer [volumetrisk spredning](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/volume.glsl) med [lys gjennom dis](https://github.com/gokayfem/glsl-studies/blob/main/volumes/lib/41_sparse_fog_sun_shaft.glsl). Tåkebankene følger høydefeltet på Kvalitet og Ultra. På Ytelse gjenstår enklere dis og snøfokk.
- `src/flow.js` løser transport av et grunt lag løssnø i 27 celler på tvers av sporet ved 30 Hz. Tyngde, overflatehelning, friksjon og avsetning styrer flyten. Hver rad er aktiv i 1,2 sekunder. Små snørygger blir stående i terrengnettet. `src/tracks.js` oppdaterer geometri, normaler og farge, og nullstiller alt ved ny start. Flyten i sporet etter skien påvirker ikke skien på nytt. Partiklene i `src/spray.js` bruker kastbaner, vind og luftmotstand som et eget visuelt lag. Dette er en forenklet modell av kornmateriale. Den følger ikke hvert enkelt snøkorn i 3D. Se også [granulær flyt og rasvinkel](https://github.com/gokayfem/glsl-studies/blob/main/granular/lib/01_dry_sand_avalanche_and_repose.glsl).
- I et fall bruker `src/impact.js` et lokalt snøfelt på 1,92 × 1,92 m med 3,75 mm mellom prøvene. Kropp og løs ski presser ned snøen og skyver materiale opp i kanter. Kontakt, hastighet og hvor mye snø som flyttes bestemmer spruten. Fordypninger påvirker de neste stegene i fallfysikken. Lange utglidninger kan fortsette utenfor feltet.
- `src/snowlight.js` og `src/gpu/dynamic-gi.js` beregner lysets retning, avstandsfall og skygge for snøfnugg i lykta. Toveis spredning bygger på [volume.glsl](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/volume.glsl). Fem prøver av belyst terreng anslår indirekte lys i spruten.
- `src/forest.js` (`bough`) og `src/cloth.js` lar et vindkast følge terrenget, med tregere respons i snøtunge greiner og friere bevegelse langs flaggkanten. Stoffmodellen holder lengden konstant langs hver tråd fra stangen og beregner nye flatenormaler. Dette er en tilnærming til tekstilfysikk. Se [vind](https://github.com/gokayfem/glsl-studies/blob/main/common/wind.glsl), [granbar](https://github.com/gokayfem/glsl-studies/blob/main/terrain/lib/38_spruce_fan_impostors.glsl) og [tynne tekstiler](https://github.com/gokayfem/glsl-studies/blob/main/fibres/lib/03_silk_membrane.glsl).
- [Foliage](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/foliage.glsl) og [Snow sliding off a pine bough](https://github.com/gokayfem/glsl-studies/blob/main/coupled/lib/03_snow_sliding_off_a_pine_bough.glsl) ligger til grunn for vind, fjæring og avlasting. Utvalgte lave grangreiner har egne treffsoner. Fart og treffsted bestemmer om kvisten bøyes eller knekker. Motstanden reduserer farten. Frakturen og snølasten er forenklet.
- Følgekameraet bruker opptil 0,085 sekunder med lagret bevegelse til å jevne ut retningsendringer og krenging. Videre synsfelt ved høy fart, siktlinjekontroll og dempet støt ved landing følger fysikken. Lukkerpasset i `src/lens.js` projiserer dybden gjennom forrige kameramatrise etter [GPU Gems 3, kapittel 27](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-27-motion-blur-post-processing-effect). Kantene får mer uskarphet enn midten. Effekten er i utgangspunktet av på små skjermer og med redusert bevegelse.
- `node tools/sky.mjs` beregner retninger, vinkeldiametre og månefase med [Astronomy Engine](https://github.com/cosinekitty/astronomy) for 60,8° N, 6,55° Ø ved 1120 m og kjøreretning 184°. `src/sky.json` gir fire faste tidspunkter 8. februar 2026 kl. 05.25, 09.18, 10.31 og 17.40 norsk tid. [Atmosfæremodellen i shader-skills](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/atmosphere.glsl) brukes til å beregne en tabell med enkel spredning i luft og aerosoler samt ozonabsorpsjon. Sol og måne følger de beregnede retningene med fysisk vinkelstørrelse. Eksponering, skyer, stjernemønster, lykt og lysstyrke er tilpasset spillet. Stjernene er prosedyregenerert. Himmelen følger ikke sanntid.
- `src/jump.js` beskriver tilløpet og landingsbakken, løft, luftmotstand og vinkel ved landing. `src/stadium.js` lager rekkverk, avstandsmerker og stolper. Satsimpulsen er en arkademekanikk.
- `src/fall.js` bruker 15 massepunkter for kroppen og seks for skien, bundet sammen med avstandsbegrensninger innenfor hver del. Snøkontakt, luftmotstand og friksjon bremser fallet. Avspillingen går med omtrent 9,4 prosent av sanntid til kroppen har vært i ro i 30 fysikksteg. Skien kan da fortsatt være i bevegelse. Svake treff og fastkjøring gir ikke utløsning.
- `src/jumper.js` laster fem GLB-filer fra Blender og styrer drakt, skifarge, ledd og refleksjoner. Gummi og lakkert metall har ulike materialparametre. `src/forest.js` former trær, snøgreiner og steiner med kode.
- `src/sluff-sound.js` bruker posisjon, masse og fart for snøen som fortsatt beveger seg. To romlige lydkilder følger snøen på hver side av hopperen med HRTF i Web Audio. Lyttepunktet følger hodet under fall, med stabil retning fra skien ved velten. Skredlyden blander filtrert støy, syntetiske snøkorn og et bearbeidet utsnitt av skiopptaket fra Vossestrand.
- `src/audio.js` kombinerer [Lydmakerens CC0-opptak fra Vossestrand](https://freesound.org/people/Lydmakeren/sounds/567839/) med syntetisert vind, snøkorn, metallkant og støt i stereo med Web Audio. Opptaket er fra en preparert bakke. Kontakt, snøtype, fart og kanting styrer avspillingen. Første kontakt etter svev utløser nedslaget, også når det samme fysikksteget avslutter hoppet. Spillet bruker syntese alene hvis lydfilen ikke kan lastes. Lyd aktiveres ved første slipp eller via lydknappen.
- `src/alpine.js` og `src/gpu/noise.js` bruker PCG og verdistøy fra [shader-skills](https://github.com/gokayfem/shader-skills/tree/6b5b79a60355a65126fede68501b22306bfc43be/skills/shader-art-coding/glsl) og flerfrekvent støy tilpasset fra [Glacial trough](https://github.com/gokayfem/glsl-studies/blob/main/terrain/lib/01_glacial_trough.glsl). Snøkorn og kompresjon bygger på ideer i [Refrozen granular crust](https://github.com/gokayfem/glsl-studies/blob/main/ice/lib/09_refrozen_granular_crust.glsl) og [Compressed footprint](https://github.com/gokayfem/glsl-studies/blob/main/ice/lib/10_compressed_footprint_with_displaced_snow.glsl). Lisenser er samlet i [public/NOTICE.txt](../public/NOTICE.txt).

Fysikken bruker kvadratisk luftmotstand, friksjon, snøkompresjon og forenklede kollisjoner. Skala og motstand er tilpasset spillbarhet. Snøen simuleres som et komprimerbart overflatelag. Parametrene er ikke kalibrert med målinger fra en ekte leke. Reprisen finnes i minnet til neste forsøk.

## Videreutvikling og drift

Kjør `npm ci`, `npm test`, `npm run check` og `npm run build` ved endringer. Nettlesertester, bildesammenligning og typekontroll er beskrevet i [testing.md](testing.md). Start utviklingsserveren med `npm run dev`. Denne bruker en midlertidig toppliste. `npm start` bruker SQLite på disk. Se [SERVER.md](../SERVER.md) for publisering og datalagring.

## Modellverktøy

Spillet laster ferdige GLB-filer fra `public/`. For å lage redigerbare Blender-filer lokalt trenger du Chrome, Blender tilgjengelig som `blender` og avhengighetene fra `npm ci`. Ta vare på eventuelle manuelle endringer før du starter. Skriptene erstatter de genererte modellene.

Kjør fra prosjektmappen.

```sh
mkdir -p model
node tools/sculpt.mjs
blender -b --factory-startup --python-exit-code 1 -P tools/Lamp.py
```

[Grunngeometrien](../tools/sculpt.js) får detaljer, materialer, lys og kamera i [Blender-skriptet](../tools/Hopper.py). De redigerbare filene lagres i `model/` og er utelatt fra Git. [Hodelykta](../tools/Lamp.py) lagres i `model/Hodelykt.blend` og `public/lykt.glb`. Skriptet lagrer også et studiobilde i mappen over prosjektet. Lyskilden starter like foran glasset og bruker kvadratisk avstandsfall, en myk lyskjegle, vinkelen mot overflaten, refleksjon og skyggekart. Lysstyrken er valgt for lesbarhet.

Start `npm run dev -- --port 5184` i et annet terminalvindu. Kjør følgende for å fornye miniatyrene og delingskortene.

```sh
node tools/render-models.mjs
node tools/render-card.mjs
npm run build
```
