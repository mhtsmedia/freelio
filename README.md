# Freelio

Markedsplass der folk finner, sammenligner og leier lokale fotografer og videografer. Flere fagfelt kommer senere. Pengene skal holdes av en betalingspartner til jobben er levert og godkjent. Freelio tar 5 % av hvert oppdrag.

Live: https://freelio.no/

Nettsiden bruker Supabase til kontoer, frilanserprofiler, oppdrag, tilbud, bestillinger, meldinger, omtaler og leveransefiler. Betaling er fortsatt simulert. Er databasen ikke satt opp, kjører siden i demo-modus med data i nettleseren.

## Sett opp Supabase

1. Åpne prosjektet på supabase.com og gå til **SQL Editor**, så **New query**.
2. Lim inn hele `database/oppsett.sql` og trykk **Run**. Skriptet lager tabeller, tilgangsregler og fillagring. Det kan kjøres flere ganger.
3. Gå til **Authentication**, så **URL Configuration**:
   - Site URL: `https://freelio.no/`
   - Redirect URLs: legg til `https://freelio.no/**`
4. Under **Authentication**, så **Sign In / Providers**, så **Email**: slå av «Confirm email» mens dere tester. Den innebygde e-posttjenesten sender bare noen få e-poster i timen. Før lansering kobler dere på egen e-post (SMTP), for eksempel Resend, og slår bekreftelsen på igjen.

Adressen og den offentlige nøkkelen ligger i `js/config.js`. Den hemmelige nøkkelen (secret / service_role) skal aldri inn i koden.

Filer: `database/schema.sql` er tabeller og regler, `database/bilder.sql` er lagring av profil- og porteføljebilder, `database/fjern-demo.sql` sletter gamle demo-frilansere og demo-oppdrag, `database/video.sql` slår på video i porteføljen, `database/meldinger.sql` lar samtaler stå når en kunde sletter kontoen, `database/innlegg.sql` slår på innlegg på Utforsk, `database/mapper.sql` slår på mapper for lagrede frilansere, innlegg og oppdrag, `database/kommentarer.sql` slår på liker og kommentarer på innlegg, `database/oppdragsgiver.sql` viser hvem som har lagt ut et oppdrag (navn og bilde fra profilen), `database/moderering.sql` lar admin skjule, stenge og slette frilansere og fjerne innlegg, kommentarer og omtaler (admin.html), `database/admin.sql` lar admin fjerne andres annonser (legg inn deg selv nederst i filen), `database/grenser.sql` setter makspris (1 000 000 kr) og lengde på tekst, `database/push.sql` slår på push-varsler (se under), `database/oppdragsvarsel.sql` slår på varsel til frilansere om nye oppdrag (se under), `database/vedlegg.sql` slår på vedlegg (bilder og filer) i meldinger, `database/sikkerhet.sql` legger inn grenser og regler som nettsiden ikke kan omgå (lengder, egne bilder, rekkefølge på bestillinger og fartsgrenser), `database/feil.sql` slår på «Meld feil» (se under), `database/juridisk.sql` tetter smutthullene fra den juridiske gjennomgangen (se under), `database/sjekkliste.sql` legger inn indekser, slår av GraphQL, renser navn, begrenser leveransefiler og setter fartsgrense på «Hent fra portefølje» (se under), og `database/oppsett.sql` er alt samlet. Har du allerede kjørt et eldre `oppsett.sql`, kjør `database/oppdatering.sql`. Den har alle endringene samlet.

### Endringer i databasen

`supabase/migrations/` viser hver endring i databasen med dato. `grunnlag` er alt fra før migrasjonene begynte, så en ny database kan bygges fra bunnen. `database/oppsett.sql` og `database/oppdatering.sql` skal alltid gi samme database, og det sjekkes automatisk.

Ny endring: lag en fil `ÅÅÅÅMMDDTTMMSS_navn.sql` i `supabase/migrations/`, legg det samme sist i `oppsett.sql` og `oppdatering.sql`, og kjør den i Supabase først når sjekkene er grønne. Slett aldri tabeller eller kolonner som er i bruk.

`database/opprydding.sql` (desember 2026) skal kjøres sist, siden de andre filene legger inn eldre utgaver av tilgangsreglene. Den gjør reglene raskere uten å endre hvem som ser hva, fjerner rettigheter som ikke brukes, og gir kontaktskjemaet sin egen type.

`supabase/migrations/20261224123033_oppdragsbilder.sql` slår på referansebilder på oppdrag. Kunden kan legge ved høyst 5 bilder. De ligger i den private mappen `oppdrag`, bare innloggede ser dem, og de slettes sammen med annonsen. Uten den får kunden beskjed om at bildene ikke kan lastes opp, men kan legge ut oppdraget uten.

### Automatiske sjekker

GitHub kjører `.github/workflows/sjekk.yml` hver gang noe sendes inn. Den bruker ingen hemmeligheter og rører aldri den ekte databasen. Nettsiden har ikke TypeScript eller byggesteg, så dette er sjekkene i stedet:

```
node tools/sjekk-js.mjs                       All JavaScript kan leses, også koden inne i sidene
python3 tools/seo-sjekk.py                    Titler, beskrivelser, lenker og sitemap
node tools/test-database.mjs <mappe>          Migrasjoner, tilgangsregler og sikkerhetssjekk i en database i minnet
node tools/test-oppdragsvarsel.mjs <mappe>    Varsel om nye oppdrag
node tools/test-oppdragsbilder.mjs <mappe>    Hvem som kan se, laste opp og slette referansebilder på oppdrag
```

`<mappe>` er en mappe med testdatabasen: `npm install --no-save --prefix <mappe> @electric-sql/pglite@0.6.4`.

### Juridisk gjennomgang (november 2026)

Kjør `database/juridisk.sql` i SQL Editor (etter `avtale.sql`, `admin.sql` og `feil.sql`), eller hele `database/oppdatering.sql`. Uten den virker ikke «Send saken til Freelio», «Meld bilde» eller de nye reglene for avbestilling.

- **Pris og dato:** databasen henter prisen fra pakken eller tilbudet, og låser dato og sted ved booking.
- **Avbestilling:** gratis til og med 30 dager før, 50 % fra 29 til 7 dager før, ingenting etter det, og ikke etter avtalt dato. 14 dagers angrerett gir full refusjon. Bestillinger fra før følger den gamle regelen.
- **Sak hos Freelio:** ny status som stopper automatisk godkjenning. Admin avgjør saken på `saker.html` (lenken ligger i kontomenyen for admin). Alt logges i `admin_log`.
- **Frilansere** oppgir om de er næringsdrivende eller privatperson, org.nr. og MVA-status. Nettsiden spør aldri om fødselsnummer eller kontonummer. Det samles inn hos betalingspartneren når utbetaling slås på.
- **Meld bilde** bruker `meld-feil.html?bilde=1`. Når «Meld feil» fjernes etter testfasen, må «Meld bilde» få en egen side.
- **Skrifter og supabase-js** ligger lokalt i `css/fonts` og `js/vendor`. Ingen kall til Google Fonts eller jsDelivr.

Venter til betaling er koblet på: at bare betalingsleverandøren kan sette en bestilling til betalt, kvitteringer i frilanserens navn, innsamling av opplysninger til Skatteetaten, og fjerning av unntaket for demo-frilansere. Plassholdere i hakeparentes i `vilkar.html`, `frilansvilkar.html` og `personvern.html` fylles inn når selskapet er stiftet.

### Sikkerhetssjekkliste (november 2026)

Kjør `database/sjekkliste.sql` i SQL Editor (eller hele `database/oppdatering.sql`), og legg inn `supabase/functions/hent-portefolje/index.ts` på nytt. Kjør så `database/sjekk-sikkerhet.sql`. `problemer` skal være 0.

- **Indekser** på kolonnene tilgangsreglene, fartsgrensene og listene slår opp i.
- **GraphQL er av.** Nettsiden bruker bare REST. Går det ikke fra SQL, slå av `pg_graphql` under Database, Extensions.
- **Navn:** usynlige tegn og tegn som snur teksten fjernes, Unicode gjøres om til én form (NFKC), og ingen kan kalle seg «Freelio», «Admin» eller «Kundeservice», eller blande latinske og kyrilliske bokstaver.
- **Leveranser:** høyst 50 MB per fil, bare bilder, video og bitene nettsiden deler store filer i.
- **Hent fra portefølje:** høyst 30 sider og 300 bilder i timen per bruker. Feilmeldinger viser aldri interne detaljer, og sidene leses med avgrensede mønstre (ingen ReDoS).
- **Nettsiden:** lenken etter innlogging (`?neste=`) kan ikke lenger brukes til å sette inn kode. Ukjente feil fra databasen vises som en vanlig melding, ikke med tabell- og regelnavn. Kartbiblioteket hentes med integritetssjekk (SRI).
- **18 år og vilkår:** alle bekrefter én gang at de er over 18 år og godtar vilkårene, også med Google og telefon. Bekreftelsen lagres på kontoen (`adult` og `vilkar` i brukerdataene). Eldre kontoer blir spurt neste gang de logger inn.
- **Cookies:** Freelio setter ingen cookies og bruker ingen statistikk. Cookie-meldingen sier det, og har ingen «Godta alle». Tar dere i bruk statistikk senere, må det spørres om samtykke først.
- **Betaling:** så lenge `H.PAY_LIVE = false` i `js/app.js`, står det på booking og bestilling at ingen penger trekkes.

### Meld feil (midlertidig)

Mens Freelio testes, ligger det en stripe øverst på sidene med knappen «Meld feil». Den åpner `meld-feil.html`, der alle kan fortelle hva som ikke virker, også uten å logge inn. Lenken finnes også i menyen og nederst på alle sider. Feilmeldingen får med seg siden du kom fra, nettleser, skjermstørrelse, versjon og de siste feilene i nettleseren.

1. Kjør `database/admin.sql` (hvis du ikke har gjort det) og så `database/feil.sql` i SQL Editor.
2. Feilene ser du nederst på `meld-feil.html` når du er logget inn som admin. Der kan du merke dem som fikset eller avvist. De ligger også i Supabase under **Table Editor → bug_reports**.
3. Når testfasen er over: sett `H.BUGS = false` i `js/app.js` (da forsvinner stripen og lenkene). Ikke slett `meld-feil.html`: meldinger fra kontaktskjemaet på `hjelp.html` leses der, på `meld-feil#admin`.

### Hent fra portefølje (Edge Function)

På «Bli frilanser» kan frilansere lime inn en lenke til porteføljen sin, så hentes beskrivelse og bilder automatisk. Det krever en liten funksjon i Supabase, fordi nettleseren ikke får lese andre nettsider:

1. I Supabase: **Edge Functions**, så **Deploy a new function**, så **Via Editor**.
2. Gi den navnet `hent-portefolje`, slett eksempelkoden («Hello …»), lim inn hele `supabase/functions/hent-portefolje/index.ts` og trykk **Deploy**.
3. Funksjonen sjekker selv at brukeren er logget inn, så **Verify JWT** kan stå på eller av.

Funksjonen henter bare vanlige nettsider (aldri interne adresser), har tidsfrist og maks størrelse, og bildene lastes opp i frilanserens egen mappe. Uten funksjonen viser skjemaet «Henting fra portefølje er ikke slått på ennå».

### Push-varsler (Edge Function)

Når noen gir tilbud på et oppdrag, eller sender en melding, får mottakeren varsel på mobilen eller PC-en, også når Freelio ikke er åpen. Hver bruker slår det på under **Min side → Varsler** (eller på sin egen annonse). På iPhone må Freelio først legges til på Hjem-skjermen (Del → «Legg til på Hjem-skjerm»).

1. I Supabase: **Edge Functions**, **Deploy a new function**, **Via Editor**. Navn: `varsle`. Lim inn hele `supabase/functions/varsle/index.ts` og trykk **Deploy**.
2. Slå **av** «Verify JWT» for `varsle` (databasen kaller den). Funksjonen sender bare om tilbud og meldinger som finnes, er nye og ikke er varslet før.
3. **Edge Functions → Secrets**: legg inn `VAPID_PUBLIC_KEY` og `VAPID_PRIVATE_KEY`. Den offentlige nøkkelen står også i `js/config.js` (`vapidPublicKey`). Den hemmelige skal aldri ligge i koden.
4. Kjør `database/push.sql` i SQL Editor. Vil du også ha varsel når noen melder en feil (gjelder alle admin), kjør `database/feil-varsel.sql` etterpå.
5. Test: Min side → Varsler → **Slå på**, så **Send test**.

### Varsel om nye oppdrag (e-post og push)

Frilansere velger fagfelt og område på `oppdrag.html` («Varsle meg om nye oppdrag»), og endrer eller sletter varslene under **Min side → Varsler**. Når noen legger ut et oppdrag, finner databasen dem som skal ha beskjed, og funksjonen `varsle` sender. Hver person får høyst én e-post og ett push-varsel per oppdrag, også når flere av varslene passer. Den som la ut oppdraget, får ikke varsel.

Gjør dette i denne rekkefølgen, før sidene publiseres:

1. Lag en konto på resend.com, og legg til domenet freelio.no der. Resend viser noen DNS-linjer som må legges inn hos leverandøren av domenet. Vent til domenet står som «Verified».
2. Lag en nøkkel i Resend med tilgangen «Sending access». Legg den i Supabase under **Edge Functions → Secrets** med navnet `RESEND_API_KEY`. Den skal aldri ligge i koden. Uten nøkkelen sendes bare push.
3. Lim inn hele `supabase/functions/varsle/index.ts` på nytt i funksjonen `varsle`, og trykk **Deploy**. «Verify JWT» skal fortsatt være av.
4. Kjør `database/oppdragsvarsel.sql` (eller hele `database/oppdatering.sql`) i SQL Editor. Kjør så `database/sjekk-sikkerhet.sql`. `problemer` skal være 0.
5. Slå på **Confirm email** i Supabase (se `BETA-SJEKKLISTE.md`), så ingen kan be om varsler til en adresse de ikke eier.
6. Publiser sidene, og test med to egne kontoer: lag et varsel med den ene, og legg ut et oppdrag med den andre. Bruk et fagfelt og et sted ingen andre har varsel for, og slett oppdraget etterpå.

- **Avsender** er `varsel@freelio.no`. Vil dere bruke en annen adresse på domenet, legg inn `EMAIL_FROM` under Secrets, for eksempel `Freelio <hei@freelio.no>`.
- **Avmelding:** alle e-postene har en lenke til `avmeld.html`, som virker uten innlogging. Knappen «Avslutt abonnement» i Gmail og andre e-postprogrammer virker også. Begge slår av e-post på alle varslene til personen. Push slås av på Min side.
- **Område:** `ny-annonse.html` lagrer en omtrentlig posisjon på nye oppdrag, og avstanden regnes i luftlinje. Mangler posisjonen, må stedsnavnet i varselet stå i området på oppdraget.
- **Avstandsfilteret på `oppdrag.html`** bruker samme formel (`H.distKm` i `js/app.js`). Det regner fra posisjonen i frilanserprofilen, eller fra et sted brukeren skriver. Oppdrag uten posisjon vises for seg selv under «Uten kjent avstand».
- **Kontaktskjemaet:** meldinger fra `hjelp.html` sendes også på e-post til adressen i Secret `KONTAKT_EPOST`, høyst 50 i døgnet. «Svar» går rett til kunden. Før freelio.no er godkjent i Resend, kommer e-posten bare fram hvis Resend-kontoen er laget med den samme adressen.
- **Grenser:** hver bruker kan ha 10 varsler. Gratis på Resend er 100 e-poster per dag og 3000 per måned.
- **Test uten å sende noe:** `node tools/test-oppdragsvarsel.mjs <mappe>` kjører SQL-filene og funksjonen mot en database i minnet. Første linjer i filen viser hvordan den settes opp.

## Kjør lokalt

```bash
python3 tools/server.py
```

Åpne http://localhost:8000. Lenkene på siden har ikke .html (freelio.no/om i stedet for freelio.no/om.html). GitHub Pages finner om.html selv, og `tools/server.py` gjør det samme lokalt. Vanlig `python3 -m http.server` gjør ikke det.

## Søkemotorer (SEO)

- `sitemap.xml` lister de offentlige sidene. Legg til nye offentlige sider der, og endre `lastmod` når innholdet på en side er endret.
- Fagfeltene har egne sider (`bilfotograf.html`, `bryllupsfotograf.html` og så videre) med egen tekst, frilansere og priser. `page:` i `js/data.js` sier hvilken side et fagfelt har. «Produkt» og «Sosiale medier» har ingen egen side ennå. Lag den når det finnes frilansere og nok å skrive. Ikke lag én side per by med samme tekst, det regner Google som spam.
- Frilanserprofiler får egen tittel, beskrivelse og strukturert data fra `seo()` i `frilanser.html`.
- Enkeltoppdrag (`annonse.html`) har `noindex`, fordi de er kortlivede og skrevet av privatpersoner.
- `img/deling.png` (1200 x 630) vises når noen deler en lenke til siden.
- Kjør `python3 tools/seo-sjekk.py` før hver push. Den sier fra om manglende titler, døde lenker, feil i strukturert data og sider som mangler i `sitemap.xml`.
- Kjør `python3 tools/indexnow.py` etter at endringene er ute. Den sier fra til Bing og andre søkemotorer som bruker IndexNow. Google bruker ikke IndexNow. Filen `8231bc67c4cba0d0c84f6df84a3138c7.txt` er nøkkelen. Den er offentlig og skal ligge der.
- `robots.txt` slipper inn alle søkemotorer og peker til sitemap.
- `llms.txt` beskriver Freelio i ren tekst for AI-tjenester. Hold faktaene der like som på siden.
- Sider som krever innlogging, har `<meta name="robots" content="noindex">`, så de ikke dukker opp i Google.
- Forsiden har strukturert data (schema.org) med navnet Freelio.no, adressen og logoen.

Siden er lagt inn i Google Search Console som domenet freelio.no. Der sender du inn `https://freelio.no/sitemap.xml`.

Filen `googlecdf507a2e116d35d.html` viser Google at kontoen bak Google-innloggingen eier siden. Ikke slett den: Google trenger den for å vise navnet Freelio når noen logger inn med Google.

## Publiser med GitHub Pages

Kjør `python3 tools/versjon.py` før hver push. Den gir CSS- og JS-filene et nytt versjonsnummer, så nettleseren ikke bruker en gammel kopi.


Settings → Pages → Deploy from a branch → `main` / root. GitHub Pages på et privat repo krever et betalt GitHub-abonnement. Ellers må repoet være offentlig.

## Sider

| Side | Fil | Innlogging |
| --- | --- | --- |
| Forside med søk, kategorier, populære og nye oppdrag | `index.html` | Nei |
| Utforsk: rutenett med arbeid fra frilansere. Trykk på et innlegg for fullskjerm med liker, kommentarer, lagring og deling | `utforsk.html?p=` | Nei |
| Søk med filter, sortering og sammenligning | `sok.html` | Nei |
| Kart over frilansere i nærheten (OpenStreetMap, eller Google Maps med nøkkel i `js/config.js`) | `kart.html` | Nei |
| Frilanserprofil med portefølje, pakker og omtaler | `frilanser.html?id=` | Nei |
| Sammenlign opptil tre frilansere | `sammenlign.html` | Nei |
| Oppdragsbørs (annonser fra kunder) | `oppdrag.html` | Nei |
| Enkelt oppdrag, tilbud og send tilbud | `annonse.html?id=` | Delvis |
| Legg ut oppdrag | `ny-annonse.html` | Ja |
| Book og betal | `book.html?id=&pk=` | Ja |
| Mine oppdrag (bestillinger, annonser, sendte tilbud) | `mine-oppdrag.html` | Ja |
| Bestilling med trygg betaling, avbestilling, feil og omtale | `bestilling.html?id=` | Ja |
| Meldinger | `meldinger.html?med=` | Ja |
| Assistent | `assistent.html` | Nei |
| Logg inn eller lag konto med e-post, Google eller telefonnummer | `logg-inn.html` | |
| Bli frilanser (lag og rediger profil) | `bli-frilanser.html` | Ja |
| Min side: oversikt med fliser, og egne visninger for konto, frilanserprofil, varsler og personvern | `min-side.html?vis=` | Ja |
| Meld deg av e-post om nye oppdrag (lenken i e-posten) | `avmeld.html?k=` | Nei |
| Lagret: mapper med frilansere, innlegg og oppdrag | `lagret.html?mappe=` | Nei |
| Slik fungerer det, trygg betaling og priser | `slik-fungerer-det.html` | Nei |
| Hjelpesenter med FAQ og kontaktskjema | `hjelp.html` | Nei |
| Meld feil (midlertidig, mens Freelio testes). Admin ser innsendte feil nederst | `meld-feil.html?fra=` | Nei |
| Fagfelt: hva du bør avklare, pris og frilansere | `bilfotograf.html`, `bryllupsfotograf.html`, `portrettfotograf.html`, `eventfotograf.html`, `boligfotograf.html`, `dronefotograf.html`, `videograf.html` | Nei |
| Om, vilkår, frilansvilkår, personvern, cookies, 404 | `om.html`, `vilkar.html`, `frilansvilkar.html`, `personvern.html`, `cookies.html`, `404.html` | Nei |
| Saker hos Freelio (bare admin) | `saker.html` | Ja |

## Struktur

```
css/style.css   Design, lys og mørk modus, animasjoner og skeleton
css/ny.css      Det nye designet oppå style.css. Slås av i js/design.js
css/finn.css    FINN-inspirert design oppå ny.css (smal bredde på alle sider, egen forside). Bare med design 'finn'
js/design.js    Velger design: STANDARD = 'ny', 'finn' eller 'gammel'. Prøv selv med ?design=finn
img/            Logo (SVG) og favicon
js/logo.js      Logoen som vektor, følger lys og mørk modus
js/data.js      Kategorier og farger
js/config.js    Adresse og offentlig nøkkel til Supabase
js/cloud.js     Henter og lagrer data i Supabase. Faller tilbake til demo-modus
js/varsler.js   Varsler om nye oppdrag: skjemaet på oppdrag.html og listen på min-side.html
js/media.js     Leveranser: komprimerte forhåndsvisninger og originaler i Supabase Storage (eller IndexedDB i demo)
database/       SQL for Supabase: tabeller og tilgangsregler
supabase/       Migrasjoner (hver endring i databasen) og Edge Functions
tools/          Lokal server, versjonsnumre og automatiske sjekker
.github/        Sjekkene som kjører på GitHub, og Dependabot
.env.example    Navn på nøklene som ligger i Supabase, uten verdier
js/vedlegg.js   Filer og bilder i meldinger
js/bilder.js    Opplasting: krymping, utsnitt, profilbilde og video. Bare på sidene som laster opp
js/avtale.js    Teksten i oppdragsavtalen (juridisk tekst). Bare på sidene som viser avtalen
js/assistent.js Svarene til assistenten. Bare på assistent.html
js/app.js       Felles kode: lagring, meny, cookies, kort, filtre, dialoger og meldinger
*.html          Én fil per side. Sidespesifikk kode ligger nederst i hver fil.
```

### Posisjonen til brukeren

Nettleseren spør om posisjonen når forsiden åpnes (`H.herVedStart` i `js/app.js`), høyst én gang i måneden, og når noen sorterer etter «Nærmest» i søket eller på oppdragslisten uten å ha skrevet et sted. Det finnes ingen egne lenker eller knapper for det. Posisjonen brukes til å sortere etter avstand, og den lagres ikke, sendes ikke til databasen og står ikke i adressen (der står bare `?sted=Min posisjon`). Varsler om oppdrag bruker fortsatt et stedsnavn.

### Rekkefølgen på frilanserne

«Finn frilanser» og kartet starter med «Tilfeldig» (`H.blandet` i `js/app.js`): listen flytter seg ett hakk hver dag og er lik for alle den dagen. Slik står alle øverst like mange dager, også nye frilansere uten omtaler. Kunden kan selv velge vurdering, avstand, pris, svartid eller antall oppdrag. Forsiden har sin egen rekkefølge.

### Mål i designet

Målene står som variabler øverst i `css/style.css` og gjelder alle de tre designene. Bruk variablene i stedet for nye tall.

- Hjørner: `--r-s` 4 px (knapper, felt, brikker og merker), `--r-m` 6 px (kort og bilder), `--r-l` 8 px (dialoger, menyer og alt som svever), `--r-full` (runde ting). Noe som ligger inni noe annet får ytre radius minus avstanden, og 0 når avstanden er like stor eller større. Unntak: knappen i søkefeltene og i valg som «Liste | Kart» har samme 4 px som boksen rundt.
- Høyder: `--h` 44 px (knapper og felt), `--h-s` 40 px (små knapper, brikker, nedtrekk og toppmenyen), `--h-l` 48 px (stort søkefelt).
- Avstander: 4, 8, 12, 16, 20, 24, 32, 40, 48 og 64 px.
- Merker og hjerter oppå bilder står 8 px fra kanten. Trykkflater på mobil og nettbrett er minst 40 px.

## Neste steg mot ekte app

1. **Komprimering av video.** Porteføljevideoer lagres som de lastes opp. En tjeneste som Mux eller Cloudflare Stream kan gjøre dem mindre.
2. **Innlogging.** Vipps Login og BankID via en leverandør som Signicat eller Criipto (OpenID Connect).
3. **Betaling med tilbakeholdt beløp.** Bruk en lisensiert leverandør med markedsplassløsning, for eksempel Stripe Connect, Adyen for Platforms eller Vipps MobilePay. Freelio skal ikke holde kundens penger selv, siden det krever konsesjon fra Finanstilsynet.
4. **Kart.** Mapbox eller Leaflet med OpenStreetMap. Vis omtrentlig posisjon.
5. **Assistent.** Koble til en språkmodell via en serverfunksjon, aldri direkte fra nettleseren.
6. **Leveranser.** Last opp originaler direkte til lagring (S3, Cloudflare R2 eller Supabase Storage) med signerte lenker. La serveren lage forhåndsvisninger: bilder i WebP og video som 720p-strøm (for eksempel Cloudflare Stream eller Mux). Originalene låses opp når kunden godkjenner.
7. **Varsler.** E-post også om tilbud, meldinger og bestillinger. I dag går det bare e-post om nye oppdrag.
8. **Juridisk.** Vilkår, personvern og cookies er utkast og må gjennomgås av advokat. Fyll inn feltene i hakeparentes.
9. **App.** Når nettsiden fungerer, kan den pakkes som app med React Native, Flutter eller Capacitor.
