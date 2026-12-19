# Public site: rendering, caching and SEO

The directory pages (practitioners, listings, place hubs, establishments) are
Server Components that read the read models built by the import
(`practitioner_pages`, `landing_pages`, `search_docs`) through the cached
functions in `apps/web/src/server/queries`.

## Routes

Every market lives on one domain (`APP_URL`, `https://apercura.org` in
production) under its own path segment
([ADR 0002, section 2](adr/0002-multi-country.md)). France is the only open
market: its pages live under `/fr`, their interface translations under
`/fr-en`, `/fr-de`, `/fr-es` and `/fr-it`. The root is the international home.

| Route (France, fr)                             | en (`/fr-en`)                 | Indexed                                                     |
| ---------------------------------------------- | ----------------------------- | ----------------------------------------------------------- |
| `/` (international home, English)              | n/a                           | yes, the `x-default`                                        |
| `/fr` (France home)                            | `/fr-en`                      | yes                                                         |
| `/fr/praticien/{prenom-nom}-{rpps}`            | `/fr-en/practitioner/…`       | when the read model says `indexable` (fr)                   |
| `/fr/{specialite}`                             | same                          | from 3 practitioners                                        |
| `/fr/{specialite}/{dept}[/{commune}][/{page}]` | same                          | from 3, deindexed below 2; page 2+ as well                  |
| `/fr/annuaire`, `/fr/annuaire/{dept}[/{c}]`    | `/fr-en/directory/…`          | when one of its listings is                                 |
| `/fr/etablissement/{nom}-{finess}`             | `/fr-en/establishment/…`      | a FINESS+ kind listed (#323), or one indexable practitioner |
| `/fr/recherche?quoi=&ou=&pres=`                | `/fr-en/search`               | never (and disallowed in robots.txt)                        |
| `/fr/rdv#t={token}` (manage an appointment)    | `/fr-en/rdv#t=…`              | never (`noindex`, no referrer, no cache)                    |
| `/fr/rdv/liste-attente` (leave a waiting list) | `/fr-en/rdv/liste-attente`    | never, like `/rdv`; see [self-hosting](self-hosting.md)     |
| `/fr/rdv/teleconsultation#t=…` (video call)    | `/fr-en/rdv/teleconsultation` | never, like `/rdv`; see [its page](teleconsultation.md)     |
| `/fr/a-propos`, `/fr/donnees`, …               | `/fr-en/about`, `/fr-en/data` | yes                                                         |
| `/fr/guides`, `/fr/guides/{slug}`              | `/fr-en/guides/…`             | yes (fr); the articles are French only                      |
| `/fr/remplacement/calcul-retrocession`         | `/fr-en/locum/…`              | yes (fr); France only, see below                            |
| `/fr/remplacement/contrat`                     | `/fr-en/locum/contract`       | yes (fr); France only, with `FEATURE_LOCUM_CONTRACTS`       |
| `/fr/widget/praticien/{slug}` (embedded card)  | same path, `/fr-en/widget/…`  | [never](#button-and-card-for-other-sites) (`noindex`)       |
| `/fr/sur-votre-site` (a town's list, its code) | `/fr-en/on-your-website`      | yes; see [below](#a-towns-list-for-other-sites)             |
| `/fr/widget/commune/{dept}[/{commune}]`        | same path, `/fr-en/widget/…`  | never (`noindex`)                                           |
| `/mcp` (MCP server for AI assistants)          | n/a, not localized            | never (`X-Robots-Tag: noindex`); see [mcp.md](mcp.md)       |

### Pharmacies on duty

Every market has a page of pharmacies on duty, `/pharmacie-de-garde…` in the routing
(`/cy/diimerevonta-farmakeia`, `/es/farmacias-de-guardia`, `/it/farmacie-di-turno`,
`/fr/pharmacie-de-garde`, `apotheken-notdienst`, `on-duty-pharmacies` in the other languages),
with a page per department (a district, province, Kreis, region where the market lists by
region) and per commune below it. What a place's page is depends on its market
(`dutyPlaceLevel`, `@apercura/core/duty`):

- **Live** where a rota Apercura reads covers it (`DUTY_MARKETS`: Cyprus; Spain's Madrid,
  Navarra, Castellón and Zaragoza; Italy's Friuli Venezia Giulia and Florence, `isDutyCovered`):
  who is on duty now and over the next 7 days (below). The credit shown is that of the rotas the
  page reads (`dutySourcesOf`).
- **Guide** elsewhere in a market with pharmacy pages (`CARE_KINDS.pharmacy`: France, the UK,
  Germany, Switzerland… and Spain's and Italy's other provinces): first that Apercura does not
  receive the area's rota, then who to ask (the official channels of the registry `DUTY_INFO`,
  each with its official source and the day it was checked), the pharmacies an authority
  designates (Denmark, Latvia, Slovenia, Geneva), the place's pharmacies from the directory
  (each linked to its page, its address and a `tel:` call), the rules of the night (France's fees
  per prescription, Germany's €2.50, the police station first where the regional agency says
  so), the emergency numbers, then the towns around and the links to the place's pharmacy
  listing and its department's page. No "on duty now", no hours: Apercura does not know the rota.
- **Hub only** in a market without pharmacy pages (Austria, Belgium, Finland, Lithuania, Poland,
  Slovenia): its hub, with the channels of its areas; every path below it answers 404.

Each market's hub says how duty works there, its official channels and emergency numbers, and
links to its departments (or regions) with pharmacies; a market with a rota shows its rota first.

The registry (`packages/core/src/duty/channels.ts`, one `registry-<cc>.ts` per market) holds only
facts an official page states (a ministry, a health agency, a pharmacists' chamber, a law),
with that page and the day it was read; a private paid directory is never cited (tested). An
area whose own channel is not verified falls back to the market's channels, and a channel whose
coverage is not verified area by area (France's 3237) tells the reader to check it. Texts live
in the catalogs: `DutyInfo` (every market's pages) and `DutyMarkets.<CC>` (the market's own).
A renamed or merged place moves (308) as its directory page does.

The proxy decides both answers (`dutyRouteAnswer`, `src/server/duty-route.ts`), not the
pages: a page rendered per request streams its shell with a 200 before a `notFound()` or a
redirect can run. An unknown place or depth, or a place of a hub-only market, is rewritten to
`/{locale}/-` (`notFoundPath`), a page that answers 404 cached or not; a moved place is redirected
(308) before rendering. The pages keep the same checks as a fallback. The proxy also tells a
guide page apart (`{ kind: "guide" }`): it gets the listings' `Cache-Control`
(`s-maxage=300, stale-while-revalidate=3600`) instead of the live pages' minute. Guide pages
never call `connection()`: they read the place's pharmacy listing (`getLandingPage`, cached for
weeks with the listing's tags) and the registry, so they are cached as the listings are.

Guide pages are **indexed** when the place has at least one pharmacy page (a department or
region with one, its communes with one), `noindex` otherwise; every hub is indexed. Their title
is the market's search ("Pharmacie de garde à {city} : ce soir, la nuit et le dimanche",
"Notdienst-Apotheke {city}: heute, nachts und am Wochenende", "Farmacia di turno a {city}",
"Farmacia de guardia en {city}", "On-duty pharmacy in {city}"), the description the number of
pharmacies and the main official channel; canonical to itself, distinct in intent from the
pharmacy listing of the same place (night, Sunday and urgent, who to ask), each linking to the
other. JSON-LD: `CollectionPage`, `BreadcrumbList` and an `ItemList` of `Pharmacy` (name,
address, telephone, url), no opening hours. The `gardes` sitemap lists every hub, the live
pages with a duty ahead and the indexed guide pages, `lastmod` the place's pharmacies' last
change or the registry's check, the later (never the time of the request).

Each page shows the pharmacies on duty **now** (or, when none is, when the next duty starts),
the next 7 days by local day, the areas below it, the notice to call before going with the
market's emergency numbers (112 and 199), what the rota does not say (Cyprus's hours are the
decree's, `CY_DUTY_HOURS`, with Sunday's on the Pharmacy Council's notice's holidays,
`CY_DUTY_HOLIDAYS`), the source's credit and when the rota was last read
(`fetched_at`). A pharmacy whose page is published is linked; the call is a `tel:` link of
44 px. No directions: a rota gives no coordinates, the pharmacy's page has them.

- **Per request, no JavaScript.** "Now" is computed for each request from the slots
  (`dutyBoard`), never cached: the pages `await connection()` and render the whole HTML
  (`instant = false`, no `ensureStatic`). The slots are read through `getDutyEntries`
  (`use cache`, five minutes, fifteen at most, tags `duty:<cc>` / `duty:<cc>:<placeId>`),
  keyed by the local day.
- **Indexed** only while the page has a duty on now or on a day it shows (`hasDutyAhead`; a
  market's hub always), `noindex` otherwise; listed in the `gardes` sitemap on the same rule, `lastmod` the latest
  `fetched_at`. JSON-LD: `CollectionPage`, `BreadcrumbList` and an `ItemList` of `Pharmacy`
  nodes whose dated `openingHoursSpecification` (`validFrom` = `validThrough`) are the
  source-backed hours of each duty.
- **A pharmacy's page** shows its own duties of the coming week (`PharmacyDuty`, read from
  `getPharmacyDuty`, a cache of its own of five minutes tagged `duty:<cc>`): dates and hours,
  never "on duty now", which a cached copy could get wrong.
- **Search**: "Qui ?" asking for a pharmacy on duty (`isDutySearch`: "διημερεύοντα
  φαρμακεία", "pharmacie de garde"…) in a market with a rota goes to its page, the place's
  when "Où ?" names one; elsewhere the query reads as before. Every market's pharmacies'
  listings, home, directory and place hubs link to the pages (the live one or the guide), and a
  pharmacy's page where no rota is read links to its town's guide.
- **Test clock.** `DUTY_TEST_NOW` pins the clock on a test server (the synthetic rota is
  December 2026's), and the `x-apercura-duty-now` header then moves it per request
  (`src/server/duty-clock.ts`); production reads the real time.

### Guides

The guides are articles in French stored in the repository as Markdown with a YAML
frontmatter (`apps/web/content/guides/{slug}.md`: title, description, category, dates of
publication, update and review, related listing slugs, official sources with the date each
was checked), registered in `src/lib/guides/catalog.ts` and validated by
`src/lib/guides/guide.ts` (official source hosts only, a restricted Markdown subset, no raw
HTML). The files are imported as text (Turbopack `text` rule, a Vite plugin in the unit
tests, Bun's loader for the jobs), so nothing is read from disk at request time. Pages are
prerendered; each guide has its own Open Graph image (`/og/guides/{slug}.png`), an `Article`
(author: the editorial team, an `Organization`) and a `BreadcrumbList`. The guides are in
`pages-0.xml` with their `lastmod` and in the warm-up's `pages` unit; listing and practitioner
pages link to the guides whose `listings` match ("Guides utiles"). Editorial rules and the
plan: [docs/guides/editorial-plan.md](guides/editorial-plan.md).

### Locum fee split calculator

`/fr/remplacement/calcul-retrocession` splits the fees of a locum period between the locum and
the practice owner ("rétrocession d'honoraires"), in France's market only (404 elsewhere). The
arithmetic is `@apercura/core/retrocession`:
integer cents, shares in basis points, one rounding (half up) on the total of the period, the
owner taking the rest, so the two shares always add up to the total.

The calculation runs in the browser: the form sends no request, puts no figure in the URL (its
boxes have no `name`), and stores nothing. Without JavaScript the form is hidden and the formula
and the worked example, both rendered on the server, give the method. The page suggests no
percentage. Each fact it states comes from a page listed in `src/lib/retrocession-sources.ts`
with the day it was read: read the page again before changing a fact (the DAS2 threshold among
them), then move its date.

### Replacement contract generator

`/fr/remplacement/contrat` makes a replacement contract as a PDF, without an account, in France's
market only and while `FEATURE_LOCUM_CONTRACTS` is on (the proxy answers 404 otherwise, and the
sitemap leaves it out). The page is static; its form posts once to `/api/locum/contract`, behind a
proof of work and 10 requests an hour per client, and nothing is stored or logged. The text and its
rules: [locum.md](locum.md#contracts).

### Practices to take over and collaborations

`/fr/remplacement/cabinets-a-reprendre` lists the openings whose practice asked for everyone to read
them, in France's market only and while `FEATURE_OPENINGS` is on (the proxy answers 404 otherwise,
and the sitemap leaves it out). Rendered on the server for each request, with no script of its own, and kept
a minute by a shared cache, as the pages of on-duty pharmacies. What it prints, and whom it never
names: [openings.md](openings.md#the-public-page).

### The API's page and the objection to commercial contact

`/fr/api` says what the API for professionals' software holds and takes requests for it;
`/fr/opposition-demarchage` records who does not want to be approached by a sales person. France's market
only, at the same paths in every language, and while `FEATURE_PRO_API_PAGE` is on (the proxy answers 404
otherwise, and the sitemap leaves them out). Both are static; their forms need a script, for the proof of
work, and say so without one: [pro-api.md](pro-api.md).

### Territory pages

`/fr/remplacement/territoires/{slug}` is the page a public body pays for, in France's market only and
while `FEATURE_TERRITORIES` is on (the proxy answers 404 otherwise, and for a page that is not
published). Rendered for each request, with no script of its own, and kept a minute by a shared
cache. It changes no ranking. What it prints and who writes it: [territories.md](territories.md).

### Open data files

`/fr/donnees-ouvertes` offers France's establishments as files, in France's market only and while
`FEATURE_OPEN_DATA` is on (the proxy answers 404 otherwise, and the sitemap leaves it out). Rendered on
the server for each request, with no script of its own: [open-data.md](open-data.md).

### Links between these tools

France's practitioners' page (`/fr/pro`) and these three pages end with the same list (`PublicTools`):
the calculator, the generator and the openings, without the page itself nor a tool whose module is
off. The first three are [pages that speak of a module](#pages-that-speak-of-a-module); the openings
page, rendered for each request, reads the flags itself.

### Pages that speak of a module

The flags are only known when the app runs, and a static page cannot read them. France's pages that
say what a module does have a copy per set of modules switched on
(`app/[locale]/with-modules/[modules]`), as static as they are, and the proxy serves the copy for the
flags it reads at each request (`src/server/public-modules.ts`):

| Page                                              | Modules it speaks of                                                        |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `/fr/pro`, the calculator, the contract generator | the contracts and the openings (the links above)                            |
| `/fr/confidentialite`, `/fr/conditions`           | every one (`PUBLIC_MODULES`), from the replacements to the professional API |
| `/fr/guides`                                      | those that have a guide (`src/lib/guides/modules.ts`): the replacements     |

The address stays the page's own; the copy's answers 404. The build prerenders the copies with every
module on, the others are rendered on their first request, then cached: only the sets really in use
are ever rendered. After a flag changes, a shared cache may serve the former page for as long as it
keeps any [public page](#caching).

So the number of modules does not multiply the pages. The build renders one copy of each page per
language, whatever the modules; a deployment has one set of flags, hence at most one more copy of each
page per language; and since a copy's own address answers 404, nobody can ask for the other sets. The
one limit is the segment, every module's name joined by hyphens, which names a folder of the page
cache: a name holds no hyphen, and all of them stay under 255 bytes together (tested).

The privacy notice and the terms print a module's text only where it is on, rather than every text
with "if this service is on": a notice names the processing that takes place. Two modules replace a
sentence that they make untrue: paid services, for which everything is no longer free, and the
agendas run by a structure. The texts are the namespace `LegalModules`, their order and conditions
`src/lib/legal/markets/fr-modules.ts`. A new module with personal data gets an entry in
`PUBLIC_MODULES`, its flag in `src/server/public-modules.ts`, a section there and its line in the
[records](legal/records-of-processing.md#legal-basis-of-each-purpose-for-the-lawyer). The guide to a
module answers 404, and leaves the index and the sitemap, while the module is off.

### The international home

`/` (`app/(international)`, its own root layout) is in English: what Apercura
is, the countries (France open and linked, with its other languages; the
markets still to open as plain text, `src/lib/markets.ts`, so the root creates
no thin or duplicate page) and links to the pages about Apercura in English
(`/fr-en/about`, `/fr-en/open-source`, `/fr-en/data`, the legal pages). It never
redirects on the visitor's language: it is the same cacheable document for
everyone, crawlers included. A browser preferring French, German, Spanish or
Italian shows, after hydration, a link to the France pages in that language
(`LanguageSuggestion`). The France footer links back to it.

### Locales

Five interface locales, all from `apps/web/src/i18n/locales.ts`: French (the
market's language, `/fr`), English (`/fr-en`, the source catalog, British
English), German (`/fr-de`), Spanish (`/fr-es`) and Italian (`/fr-it`). The
locale stays the internal `[locale]` segment; next-intl's custom prefixes
(`LOCALE_PREFIXES`, `localePrefix: { mode: "always" }`) map it to the URL, with
no locale detection and no locale cookie. Route segments are translated per
locale in `routing.ts`; listing slugs stay French in every locale (they are
data):

| fr                  | en               | de                     | es               | it                |
| ------------------- | ---------------- | ---------------------- | ---------------- | ----------------- |
| `/praticien/…`      | `/practitioner`  | `/behandler`           | `/profesional`   | `/professionista` |
| `…/signaler`        | `…/report`       | `…/meldung`            | `…/notificacion` | `…/segnalazione`  |
| `…/retrait`         | `…/removal`      | `…/entfernung`         | `…/retirada`     | `…/rimozione`     |
| `/etablissement/…`  | `/establishment` | `/einrichtung`         | `/centro`        | `/struttura`      |
| `/annuaire`         | `/directory`     | `/verzeichnis`         | `/directorio`    | `/elenco`         |
| `/recherche`        | `/search`        | `/suche`               | `/buscar`        | `/cerca`          |
| `/a-propos`         | `/about`         | `/ueber-uns`           | `/acerca-de`     | `/chi-siamo`      |
| `/donnees`          | `/data`          | `/daten`               | `/datos`         | `/dati`           |
| `/accessibilite`    | `/accessibility` | `/barrierefreiheit`    | `/accesibilidad` | `/accessibilita`  |
| `/confidentialite`  | `/privacy`       | `/datenschutz`         | `/privacidad`    | `/privacy`        |
| `/mentions-legales` | `/legal-notice`  | `/impressum`           | `/aviso-legal`   | `/note-legali`    |
| `/conditions`       | `/terms`         | `/nutzungsbedingungen` | `/condiciones`   | `/condizioni`     |

Switzerland (#154) has three market languages, each indexed: German under `/ch`
(`de-CH`), French under `/ch-fr` (`fr-CH`), Italian under `/ch-it` (`it-CH`);
`/ch-de/…` answers 301 to `/ch/…`. Each takes its language's route segments,
with a facility's page under `/ch/einrichtung/…`, `/ch-fr/etablissement/…` and
`/ch-it/struttura/…` and an establishment's under `/organisation`
(`/organizzazione` in Italian). Each language writes its own listing slugs and
cantons' names (#262): `/ch/apotheke/genf`, `/ch-fr/pharmacies/geneve`,
`/ch-it/farmacie/ginevra` are one page, the German listing slug and the canton's
own slug staying its key in the database (`src/lib/localized-slugs.ts`); a
district and a commune keep their one slug. A canton is named in the page's
language too (#280: "Zurich" on `/ch-fr`, "Ginevra" on `/ch-it`, `placeName`). A stored slug the language writes
otherwise answers 308 to the language's URL (`/ch-fr/apotheke/geneve` →
`/ch-fr/pharmacies/geneve`). Every Swiss page names its two other languages as
hreflang alternates. A path is read with its own locale's route table first
(`src/lib/own-pathname.ts`): `/fr/etablissement/…` is France's establishment
page, never the Swiss French form of a facility's page.

Estonia (#165) is `/ee`, in Estonian (`et-EE`, the English catalog with the
Estonian texts on top, `messages/ee.json`). Its route segments are the English
ones in Estonian (`ESTONIAN_SEGMENTS` in `src/i18n/routing.ts`): a provider's or
pharmacy's page under `/ee/asutus/…` (an institution, never a person), an
establishment's under `/ee/organisatsioon/…`, the directory under
`/ee/kataloog`, the search under `/ee/otsing`, and the legal pages under
`/ee/oigusteave`, `/ee/privaatsus`, `/ee/kasutustingimused`,
`/ee/ligipaasetavus` and `/ee/andmed`. Its listing slugs are Estonian, without
diacritics (`/ee/perearstikeskused/tartu-linn/tartu-linn`, `/ee/apteegid`).

Poland (#164) is the locale `pl-PL` under `/pl`: the English paths with their
segments in Polish (`POLISH_SEGMENTS` in `routing.ts`), an establishment's page
under `/pl/placowka/…` (`…/zgloszenie`, `…/usuniecie`, `…/to-ja`), the directory
under `/pl/katalog`, the search under `/pl/szukaj`, and `/pl/o-projekcie`,
`/pl/dane`, `/pl/dostepnosc`, `/pl/prywatnosc`, `/pl/nota-prawna`,
`/pl/regulamin`; its listing slugs are Polish (`/pl/szpitale/malopolskie`,
`/pl/stomatologia/powiat-krakowski/skawina`), and a reference reads `pl:290629`.

Norway (#172) is `/no`, in Norwegian Bokmål (`nb-NO`, the English catalog with
the Bokmål texts on top, `messages/no.json`). Its route segments are the English
ones in Norwegian (`NORWEGIAN_SEGMENTS` in `src/i18n/routing.ts`): an
establishment's page under `/no/virksomhet/…` (an establishment, never a
person), an organisation's under `/no/organisasjon/…`, the directory under
`/no/katalog`, the search under `/no/sok`, and the legal pages under
`/no/juridisk`, `/no/personvern`, `/no/vilkar`, `/no/tilgjengelighet` and
`/no/data`. Its listing slugs are Norwegian, `ø` written `o`
(`/no/legekontorer/vestland/bergen`, `/no/apotek`); a county is a listing of its
own, and Oslo, a county and a municipality, has the county's page only.

Ireland (#171) is one market in English under `/ie` (`en-IE`: the English
catalog with `messages/en-IE.json`), with the English route segments: a
facility's page under `/ie/facility/…`, an establishment's under
`/ie/establishment/…`; its listing slugs are English and never the UK's
(`/ie/pharmacy/cork`, `/ie/nursing-homes/cork/cork`). No Irish interface yet.

Finland (#173) is the locale `fi-FI` under `/fi` (the English catalog with the
Finnish texts on top, `messages/fi.json`): the English paths with their segments
in Finnish (`FINNISH_SEGMENTS` in `routing.ts`), a service location's page under
`/fi/toimipiste/…` (`…/ilmoita`, `…/poisto`, `…/tama-on-meidan`), an
establishment's under `/fi/organisaatio/…`, the directory under `/fi/hakemisto`,
the search under `/fi/haku`, and `/fi/tietoa`, `/fi/aineisto`,
`/fi/saavutettavuus`, `/fi/tietosuoja`, `/fi/oikeudelliset-tiedot`,
`/fi/kayttoehdot`; its listing slugs are Finnish, without diacritics
(`/fi/terveysasemat/pirkanmaan-hyvinvointialue/tampere`, `/fi/neuvolat`), a
wellbeing services county is a department and Helsinki, its own, has the
department's page only (`/fi/terveysasemat/helsinki`), and a reference reads
`fi:` and the location's 32-digit key. Swedish (`/fi-sv`) is a follow-up.

Lithuania (#170) is indexed in Lithuanian under `/lt` (`lt-LT`, the English catalog with the
Lithuanian texts on top, as Czechia's). Its route segments are Lithuanian: an institution's page
under `/lt/istaiga/…`, an establishment's under `/lt/organizacija/…`, the directory `/lt/katalogas`,
search `/lt/paieska`, `/lt/apie`, `/lt/duomenys`, `/lt/prieinamumas`, `/lt/privatumas`,
`/lt/teisine-informacija` and `/lt/naudojimo-salygos`; its listing slugs are Lithuanian
(`/lt/odontologijos-klinikos/kauno-miesto-savivaldybe`).
Slovenia (#167) has one market language, indexed: Slovenian under `/si`
(`sl-SI`, the English catalog with `messages/si.json` on top, as Czechia's
`cs-CZ`; plurals `one`, `two`, `few` and `other`). Its route segments are
Slovenian (`SLOVENIAN_SEGMENTS` in `routing.ts`): a doctor's page under
`/si/zdravnik/{ime-priimek}-si{number}`, an establishment's under
`/si/organizacija`, `/si/imenik`, `/si/iskanje`, `/si/o-projektu`,
`/si/podatki`, `/si/dostopnost`, `/si/varstvo-osebnih-podatkov`,
`/si/pravno-obvestilo` and `/si/pogoji-uporabe`; its listing slugs are
Slovenian too (`/si/druzinski-zdravnik/osrednjeslovenska`). A doctor's page lists
each practice with its ZZZS activities and, for each, whether the doctor takes
new patients, with the date of the insurer's list it comes from.

Croatia (#245) has one market language, indexed: Croatian under `/hr`
(`hr-HR`, the English catalog with `messages/hr.json` on top, as Slovenia's;
plurals `one`, `few` and `other`). Its route segments are Croatian
(`CROATIAN_SEGMENTS` in `routing.ts`): a doctor's page under
`/hr/lijecnik/{ime-prezime}-hr{code}` (HZZO's seven-digit doctor code), an
establishment's under `/hr/ustanova`, `/hr/imenik`, `/hr/trazilica`,
`/hr/o-projektu`, `/hr/podaci`, `/hr/pristupacnost`,
`/hr/zastita-osobnih-podataka`, `/hr/impresum` and `/hr/uvjeti-koristenja`;
its listing slugs are Croatian (`/hr/obiteljska-medicina/splitsko-dalmatinska/split`).
A doctor's page lists each practice (the health centre or private practice
and its address, with the settlement as its town line), credited with HZZO's
source statement, the list's date and URL.

Cyprus (#174) is `/cy`, in Greek (`el-CY`, the English catalog with the Greek
texts on top, `messages/cy.json`). Its route segments are the English ones in
Greek written in Latin letters (`CYPRIOT_SEGMENTS` in `src/i18n/routing.ts`): a
facility's page under `/cy/monada/…` (a facility, never a person), an
organisation's under `/cy/foreas/…`, the directory under `/cy/katalogos`, the
search under `/cy/anazitisi`, and the legal pages under `/cy/nomiki-dilosi`,
`/cy/aporrito`, `/cy/oroi-chrisis`, `/cy/prosvasimotita` and `/cy/dedomena`. Its
listing slugs are Greek transliterated as ELOT 743 writes it
(`/cy/farmakeia/eparchia-lefkosias/strovolos`, `/cy/nosokomeia`,
`/cy/kentra-ygeias`); a district is a listing of its own, and a reference reads
`cy:f1197` (a pharmacy) or `cy:m3fa9c01b2e` (a state facility). An English
interface (`/cy-en`) is a follow-up.

Latvia (#166) is `/lv` (`lv-LV`): the English route segments in Latvian, as
Czechia's are in Czech, a place's page under `/lv/iestade/…` (`/zinot` to report
an error, `/dzesana` to ask for removal), `/lv/katalogs`, `/lv/meklet`,
`/lv/dati`, `/lv/privatums`, `/lv/juridiska-informacija`,
`/lv/lietosanas-noteikumi`, `/lv/pieklustamiba`; its listing slugs are Latvian
(`/lv/aptiekas/riga`, `/lv/gimenes-arstu-prakses/siguldas-novads/sigulda`).

Sweden (#175) is `/se`, in Swedish (`sv-SE`, the English catalog with the
Swedish texts on top, `messages/se.json`). Its route segments are the English
ones in Swedish (`SWEDISH_SEGMENTS` in `src/i18n/routing.ts`): a facility's page
under `/se/verksamhet/…` (a pharmacy or a health centre, never a person), an
organisation's under `/se/organisation/…`, the directory under `/se/katalog`,
the search under `/se/sok`, and the legal pages under
`/se/juridisk-information`, `/se/integritet`, `/se/villkor`,
`/se/tillganglighet` and `/se/data`. Its listing slugs are Swedish and never
Norway's (`/se/apoteken/stockholms-lan/stockholm`,
`/se/vardcentraler/vastra-gotalands-lan/goteborg`); Gotland's municipality has
its county's page only.

Malta (#176) is the locale `en-MT` under `/mt` (the English catalog with Malta's
overrides, `messages/en-MT.json`), with Ireland's English paths: a pharmacy's page
under `/mt/facility/…` (its URL ending with its licence number, `…-dl001`), an
establishment's under `/mt/establishment/…`; its one listing slug is English and
never the UK's or Ireland's (`/mt/community-pharmacies/northern-harbour/sliema`):
the NSO's districts are departments, the 68 localities communes. A Maltese
interface (`/mt-mt`) is a follow-up.

The Netherlands (#246) is the locale `nl-NL` under `/nl` (the English catalog with
the Dutch texts on top, `messages/nl.json`, the Dutch catalog Belgium's `nl-BE`
builds on), with the English route segments in Dutch (`DUTCH_SEGMENTS`): a
pharmacy's, hospital location's or GP out-of-hours post's page under
`/nl/zorglocatie/…` (its URL ending with its key, `…-a000018005195`, `…-z101804`,
`…-h67`), an establishment's under
`/nl/organisatie/…`, the directory under `/nl/overzicht`, the search under
`/nl/zoeken`, and the legal pages under `/nl/juridische-informatie`,
`/nl/privacy`, `/nl/voorwaarden`, `/nl/toegankelijkheid` and `/nl/gegevens`. Its
listing slugs are Dutch, in the singular (`/nl/apotheek/noord-holland/amsterdam`,
`/nl/ziekenhuis/utrecht/utrecht`, `/nl/buitenpolikliniek/zeeland/goes`,
`/nl/huisartsenpost/fryslan/sudwest-fryslan`): CBS's
provinces are departments, its municipalities communes. A postcode is read as
`1431 LA`, `1431LA` or its area `1431`.

Belgium (#247) is two locales, as Switzerland: `nl-BE` under `/be` (the English
catalog with the Dutch texts and Belgium's overrides on top, `messages/nl.json` and
`messages/nl-BE.json`) and `fr-BE` under `/be-fr` (the French catalog with
Belgium's overrides, `messages/fr-BE.json`), each the hreflang alternate of the
other; `/be-nl/…` redirects to `/be/…`. The Dutch pages take the Netherlands'
route segments (`/be/zorglocatie/…`, `/be/overzicht`, `/be/zoeken`,
`/be/juridische-informatie`, `/be/gegevens`), the French ones Switzerland's French
segments (`/be-fr/etablissement/…`, `/be-fr/annuaire`, `/be-fr/recherche`,
`/be-fr/mentions-legales`, `/be-fr/donnees`). A place of care's URL ends with its
key (`…-v10265`, a Flemish facility's CoBRHA number; `…-w193088113`, a Walloon
care home's SPW number; `…-r82653106`, a maison médicale's INAMI number, #333). Listing slugs are Dutch and plural on the Dutch pages,
French on the French ones, and a province, the Brussels-Capital Region and a
municipality of Brussels take their name in the page's language (#262):
`/be/woonzorgcentra/luik/liege` and `/be-fr/maisons-de-repos/liege/liege` are one
page, `/be/woonzorgcentra/brussel-hoofdstad/brussel` and
`/be-fr/maisons-de-repos/bruxelles-capitale/bruxelles` another; the old URLs
(`/be-fr/woonzorgcentra/…`) answer 308. The pages name them in their language
too (#280: "Luik", "Flandre orientale", "Elsene"), and say a province or the
Region as one: "Woonzorgcentra in de provincie Luik", "Maisons de repos dans la
province de Liège" (`Listing.placeIn`), never "à Liège", which is the city's
page. A Walloon home's site merged into its home's page answers 308 there
(`practitioners.merged_into_id`). The provinces and the Brussels-Capital
Region are departments, the municipalities communes. A postcode is read as `9000` or `B-9000` on Belgium's pages only.

Denmark (#295) is the locale `da-DK` under `/dk` (the English catalog with the
Danish texts on top, `messages/da.json`), with the English route segments in
Danish, the Danish letters spelled out (`DANISH_SEGMENTS`): a pharmacy's or a
branch's page under `/dk/virksomhed/…` (its URL ending with `ap` and its numbers,
`…-ap3`, `…-ap3f1`), the directory under `/dk/oversigt`, the search under
`/dk/soeg`, and the legal pages under `/dk/juridisk-information`, `/dk/privatliv`,
`/dk/vilkaar`, `/dk/tilgaengelighed` and `/dk/data`. Its one listing is
`apoteker` (`/dk/apoteker/midtjylland/viborg`): the regions of 2027 are
departments (`nordjylland`, `midtjylland`, `syddanmark`, `oestdanmark`), the 98
municipalities communes. A page prints the postal district its address writes
(`2900 Hellerup`) where it is not the municipality's name. A postcode is read as
`8800` or `DK-8800` on Denmark's pages only.

Slovakia (#296) is the locale `sk-SK` under `/sk` (the English catalog with the
Slovak texts on top, `messages/sk.json`), with the English route segments in
Slovak (`SLOVAK_SEGMENTS`): a facility's or pharmacy's page under
`/sk/zariadenie/…` (its URL ending with the key of its register: `…-bl14019`,
`…-t26863`, `…-tl11719`, `…-b3fa9c01b2e`), the directory under `/sk/adresar`, the
search under `/sk/vyhladavanie`, and the legal pages under `/sk/pravne-informacie`,
`/sk/ochrana-osobnych-udajov`, `/sk/podmienky-pouzivania`, `/sk/pristupnost` and
`/sk/udaje`. Only two of the eight self-governing regions are covered (Banská
Bystrica, Trnava): the eight regions are regions, the 79 districts departments
(`/sk/lekarne/zvolen`), the municipalities communes (`/sk/lekarne/zvolen/zvolen`),
every region's places imported, and a search for a kind of care elsewhere answers
that the region is not covered yet (the regional gap, `SK_LIST_REGIONS`). The home,
the about page, the hubs and the data page say it. A facility named after its
doctor shows its kind's label first, then its name as the register gives it. A
postcode is read as `974 01` or `97401` on Slovakia's pages only.

Iceland (#294) is the locale `is-IS` under `/is` (the English catalog with the
Icelandic texts on top, `messages/is.json`), with the English route segments in
Icelandic, `þ` written `th`, `ð` `d`, `æ` `ae` and the accents dropped
(`ICELANDIC_SEGMENTS`): a pharmacy's, branch's or medical centre's page under
`/is/starfsstod/…` (its URL ending with a letter for its kind and ten hexadecimal
digits derived from its name, `…-a3fa9c01b2e`, `…-u…`, `…-l…`), the directory under
`/is/yfirlit`, the search under `/is/leit`, and the legal pages under
`/is/lagalegar-upplysingar`, `/is/personuvernd`, `/is/skilmalar`, `/is/adgengi` and
`/is/gogn`. Its listings are `lyfjabudir`, `lyfjautibu` and `laeknastodvar`
(`/is/lyfjabudir/nordurland-eystra/akureyri`): the eight regions are departments
(`hofudborgarsvaedid`, `sudurnes`, `vesturland`, `vestfirdir`, `nordurland-vestra`,
`nordurland-eystra`, `austurland`, `sudurland`), the 62 municipalities communes.
Icelandic names a place with a case after "í" or "á", so the texts put a place
after a dash or a colon (`Apótek – Akureyri`), as Finland's do. A page prints the
post town its address writes (`640 Húsavík`), in the nominative, where it is not
the municipality's name. A postcode is read as `600` or `IS-600` on Iceland's pages
only.

Each segment follows the locale's prefix: `/fr/annuaire`, `/fr-de/verzeichnis`.

Only French pages are indexed in v1 (`INDEXABLE_LOCALES`): pages in the other
locales exist for the interface, are always `noindex`, stay out of the
sitemaps and get no hreflang until their market opens
([ADR 0002](adr/0002-multi-country.md)). Dates, times and numbers use each
locale's own conventions (`LOCALE_TAGS`: `fr-FR`, `en-GB`, `de-DE`, `es-ES`,
`it-IT`, a 24-hour clock in all of them); emails use the recipient's stored
locale. The catalogs (`apps/web/messages/{fr,en,de,es,it}.json`) are checked
by `src/i18n/catalogs.test.ts`: the same keys as `en.json`, the same ICU
arguments and tags in every message, and every plural form each language
selects.

Reserved first segments (`RESERVED_SEGMENTS` in `@apercura/core/taxonomy`) are
never treated as listing slugs; the former locale prefixes (`en`, `de`, `es`,
`it`) stay among them.

### Former URLs

Until November 2026 the French directory lived on apercura.fr without a prefix
and its translations under `/en`, `/de`, `/es`, `/it`. `src/lib/market-path.ts`
maps every such path to its new one, keeping everything after the prefix
(translated segments did not change) and the query:

| Former path (apercura.fr)                                | New path (apercura.org)                                        |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| `/`                                                      | `/fr`                                                          |
| `/praticien/{slug}`, `/annuaire/…`, `/{spec}/…`          | `/fr/praticien/{slug}`, `/fr/annuaire/…`, `/fr/{spec}/…`       |
| `/recherche?quoi=…`, `/rdv#t=…`, `/pro/…`                | `/fr/recherche?quoi=…`, `/fr/rdv#t=…`, `/fr/pro/…`             |
| `/a-propos`, `/mentions-legales`, …                      | `/fr/a-propos`, `/fr/mentions-legales`, …                      |
| `/en`, `/en/practitioner/…`, `/en/legal-notice`          | `/fr-en`, `/fr-en/practitioner/…`, `/fr-en/legal-notice`       |
| `/de/impressum`, `/es/aviso-legal`, `/it/note-legali`    | `/fr-de/impressum`, `/fr-es/aviso-legal`, `/fr-it/note-legali` |
| `/fr/…`                                                  | unchanged                                                      |
| `/sitemaps/{kind}-{k}.xml`                               | `/sitemaps/fr/{kind}-{k}.xml`                                  |
| `/robots.txt`, `/sitemap.xml`, `/og/…`, `/.well-known/…` | same path                                                      |

The fragment of `/rdv#t=…` never reaches the server; browsers keep it across
the redirect.

## Status codes

Each page decides its status before rendering anything (no Suspense above the
decision, `instant = false`), with the pure rules of `@apercura/core`
(`practitionerRoute`, `landingRoute`, `parsePageSegment`):

- practitioner: Luhn check of the trailing RPPS before any database access
  (404), then 404 without a page, without a public place or while the page is
  withheld by a removal request (GDPR art. 21: it answers like an unknown page,
  as its Open Graph image and the contact form do), 308 when the name part is
  not the canonical slug;
- listing: 404 for an unknown listing or place, an empty listing or a page
  past the end; 308 for old place slugs, merged communes, the Paris city
  (its department page) and page `1`;
- search: a query naming a page (an RPPS, a specialty in one place, a
  specialty alone) answers 307 from the proxy, before the page streams. A
  place that lists none of the specialty is never widened to its department's
  page without a word (#347): the search says it lists none there, with the
  nearest places of its department that do and the department's page; a place
  of an area its market's sources leave out (the north of Cyprus, Åland,
  Brussels' places of care other than the Flemish Community's, the
  German-speaking Community's care homes: `AREA_GAPS`) says so, and so do
  the listing pages of those areas;
- former scheme, in the proxy (`marketPath`): on the canonical host an
  unprefixed French path answers 301 (308 for other methods than GET and HEAD)
  to its `/fr` path, a former locale prefix 307 to `/fr-{locale}` (temporary:
  none is left: `/es` is Spain's since #148, `/it` Italy's since #150 and `/de`
  Germany's since #152, so only apercura.fr still maps `/es/…`, `/it/…` and `/de/…`
  to `/fr-es/…`, `/fr-it/…` and `/fr-de/…`); `/` is the
  international home and never redirects;
- canonical path, in the proxy: paths with capitals answer 308 to the
  lowercase path (the practitioner space `/{prefix}/pro/…` and percent-escapes
  are left as they are); next-intl's redirects of a path in another locale's
  form (`/fr-en/annuaire` → `/fr-en/directory`, `/fr-de/annuaire` →
  `/fr-de/verzeichnis`) are 308.

Next.js 16.4 repeats the (identical) `Location` header on the first, uncached
render of a page-level redirect; clients follow either copy.

## Caching

Pages export `ensureStatic = "navigation"`: the first request waits for the
complete page, which is then cached and served with `x-nextjs-cache: HIT`.
Queries are tagged with the import's cache tags and their coarse form
(`practitioner:{id}` and `practitioner:*`, `listing:{slug}:{place}`…), so
`/api/revalidate` refreshes them after each import. Practitioner pages use
`cacheLife("max")`; listings, hubs and establishments `cacheLife("weeks")`
(their neighbour counts are not tagged precisely).

### Revalidation after an import

The import sends its tags to `/api/revalidate` once it has committed
([data-import.md](./data-import.md), step 8): the precise ones, or above
20,000 of them the coarse `practitioner:*`, `listing:*`, `site:*` and `place:*`,
which every page query carries too. With any change it also sends `sitemap`,
the tag of every sitemap query: a precise tag (`practitioner:12`) never matches
them, and an import always changes what they list. For the same reason the
views that sum up a market or a place carry tags the drain derives from the
precise ones (#275): the home's figures, the directory index and the listing
coverage `market:<cc>`, a place hub `hub:<place id>`, and a place slug that
resolves to nothing yet `market:<cc>` too. A market's import expires its own
summaries, never another market's; before, they waited for a coarse tag, and a
market's first import left them empty for weeks.

- **Pages** are revalidated with the `max` profile (stale-while-revalidate): the
  next request for a page still gets the copy from before the import, once, and
  triggers its render; the one after gets the new page. A national import marks
  400,000 pages at once, and none of their visitors waits for a render: the cache
  warm-up, which the import restarts, walks them and takes that one stale answer
  for most of them.
- **Sitemaps** are expired at once (`expire: 0`): the very next request for
  `/sitemap.xml` or a sitemap file reads the new data. Their queries are also cached
  five minutes at most (`revalidate` and `stale` of 300 seconds; a production
  server's in-memory cache drops an entry past its `revalidate`), so a sitemap
  never lags behind the data longer than that, even when a revalidation does not
  reach it. They are answered with `Cache-Control: public, max-age=0, s-maxage=300`.

`e2e/revalidation.spec.ts` checks both on a production build: it fills the
caches, changes the data, runs the import's own drain (`etl:outbox`) with
coarse, then precise tags, and reads the new sitemaps on the next request and
the new pages right after.

**Known limit (Next.js 16.4)**: Next.js timestamps the `"use cache"` entries with
the server process's monotonic clock (`performance.timeOrigin +
performance.now()`) but marks revalidated tags with the wall clock
(`Date.now()`, written last by its file-system cache over the in-memory
handler's own mark). The two drift apart in a long-running process; when the
monotonic clock is ahead (the system clock was stepped back after the server
started), every revalidation, `max` or `expire: 0`, misses the entries younger
than the gap, and they keep being served until their own lifetime ends: five
minutes for the sitemaps, weeks for the pages. A server in that state shows what
#97 reported in production: the sitemap index from before the first national
import, served for over half an hour across many requests, until a new
deployment restarted the server (sitemaps were then cached for an hour). Restarting the
app (`docker compose restart app`) clears it.

Online booking keeps practitioner pages static. The read model query also
returns whether an agenda is open and the denormalized next free time
(`directory.practitioners.next_free_at`); the booking services revalidate
`practitioner:{id}` whenever either changes (a hold, a confirmation, a
cancellation, an agenda opened or paused), and `bun run jobs:tick` does the
same through `/api/revalidate` as time passes. The booking panel is a client
island loaded on demand: it reads `?rdv=1` in the browser (the server never
looks at it) and fetches the free times itself, so no session, cookie or search
parameter ever reaches the cached HTML.

`/rdv` is rendered per request and reads its token from the URL fragment in the
browser; every `booking.manage.*` call is a POST with the token in its body, so
a link scanner opening the email link changes nothing. It sends
`Referrer-Policy: no-referrer` (header and meta) and `X-Robots-Tag: noindex`.

`generateStaticParams` prerenders a few pages from the database at build time.
**A build without a database works**: the params fall back to values that
answer 404 before any query, and pages without params (`/annuaire`,
`/donnees`) prerender an empty state cached for minutes, replaced on the first
requests after deployment. Sitemaps and robots.txt are rendered at request time.

`APP_URL` must be set **at build time** as well as at runtime: static pages
bake canonical URLs, Open Graph and JSON-LD on it.

### Cache warm-up

Every other page is rendered on its first request, and an import expires the
pages it changed (stale-while-revalidate: the next visitor gets the old page
and triggers the render). So that this first visitor is not a crawler on a cold
page, `jobs:tick warm` (scheduled every five minutes by the image's crontab,
`apps/web/src/server/warm/`) requests the site's pages from the app itself,
as a visitor would:

- **What**: the URLs of the sitemaps, from the same queries
  (`src/server/queries/sitemap-sql.ts`), highest value first: the homes, the
  static pages and the sitemap files themselves, then the listings, the place
  hubs, the establishments and the practitioners, chunk by chunk, up to the
  walk's budget (below).
- **Where**: `INTERNAL_APP_URL` (`http://app:3000` in the image's stack), with
  `APP_URL`'s host as `Host` and `X-Forwarded-Host`, so the canonical host
  redirect lets it through.
- **How much**: `WARM_CACHE_CONCURRENCY` requests at a time (4), at most
  `WARM_CACHE_MAX_URLS` (5000) and `WARM_CACHE_MAX_SECONDS` (240) per run. It
  checks `/api/health` before starting and every 15 seconds, and stops when the
  health check fails or takes over 2 seconds, when the p95 of its last 100
  requests exceeds `WARM_CACHE_MAX_P95_MS` (3000), on a 429 or 503, or when
  errors pass a tenth of its requests: live traffic always comes first.
- **Within what the cache holds**: a walk warms at most `WARM_CACHE_BUDGET_URLS`
  URLs, by default what half of the page cache holds (`CACHE_MAX_MEMORY`, 1 GB
  by default, at 32 KB a page: 16,384 URLs). The page cache is bounded and
  evicts the least recently used pages first, so warming more than it holds
  would only push out what the walk warmed first, the hubs and listings, to
  make room for practitioners nobody asked for yet. Once the budget is reached
  the walk is over (`"stopped":"budget"`) until the next build or import.
  `WARM_CACHE_BUDGET_URLS=0` walks every URL, as before the cache was bounded.
- **Resumable**: its cursor (`directory.cache_warmup`, one row: the unit
  reached and the offset in it) is saved as it goes, so the next run continues
  there. A finished walk waits.
- **When it starts over**: on a new build (the `.next/BUILD_ID` of the image the
  scheduler shares with the app), on a new successful import (the last
  `succeeded` row of `directory.etl_runs`), and when the import asks for it after
  draining its invalidation outbox (it sets `restart_requested_at`, the only
  column of the row its role may write). `jobs:tick warm --restart` forces it.
- **Logs**: one JSON line per run, e.g.
  `{"job":"warm","result":{"warmed":5000,"errors":0,"remaining":182000,"stopped":"count",…}}`
  (`"locked"` when a run is still going). `WARM_CACHE=false` turns it off.

A run warms up to 5,000 pages in four minutes: at the default budget a walk is
over within its first four runs, twenty minutes after a deploy or an import.
The pages past the budget (most practitioners) are rendered on their first
request, a few hundred milliseconds, and kept while they are visited.

Why a budget: a page weighs about 24 KB compressed in the cache (a
practitioner, a listing with its place, the home; 13 KB for a country-wide
listing, measured on the synthetic fixtures), 32 KB with the cached queries it
brings along and some margin for real pages, which list more. Before the cache
was bounded, every page went to the app's disk uncompressed (about 330 KB
each: HTML, segments and RSC payload), and a walk of every market's sitemaps
filled the disk ([issue #129](https://github.com/maxgfr/apercura/issues/129)).

### Cache-Control

The proxy (`src/proxy.ts`, `src/lib/public-cache.ts`) gives every public page,
and the practitioners' Open Graph images, an explicit
`Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=3600`:
a CDN or caching proxy may serve a page five minutes, then stale for an hour
while it fetches the new one, which the app answers from its own cache. Without
it Next.js would derive the header from the cache lifetimes
(`s-maxage=2592000` on a practitioner page, a year on a static page and on a
404): a shared cache would keep a page for a month after a removal request.
Next.js keeps a Cache-Control the response already has, and still answers
errors with `private, no-cache, no-store`.

The pages of on-duty pharmacies say who is on duty at the time of the request:
they get `public, max-age=0, s-maxage=60` instead (`DUTY_PAGE_CACHE_CONTROL`),
a minute in a shared cache and never a stale copy.
So does the page of practices to take over: an opening taken back, or a name taken
off one, is not served an hour later.

The practitioners' presentation page (`/fr/pro`, `/fr-en/pro`…) gets it too: it
is static, without a nonce (Next.js would give it a year). Never on the
practitioner space below it (`/fr/pro/connexion`, `/fr/pro/agenda`…), `/rdv`
(both rendered per request with a nonce), search results, the
report and removal forms, the API, and anything but GET and HEAD: those keep
Next.js's own `private, no-cache, no-store` (or `next.config.ts`'s). RSC
payloads of client navigations carry the same public header (the proxy cannot
tell them apart from the documents); they are the same public content, and
Next.js separates them with `Vary: rsc, …` and a `?_rsc=` parameter.

## Sitemaps and robots

- `/sitemap.xml`: hand-written index (Next.js has none) listing
  `/sitemaps/international.xml` (the international home), then each open
  market's files under its segment: France's `/sitemaps/fr/pages-0.xml` (static
  pages, then the guides with their `lastmod`) and
  every non-empty chunk
  `/sitemaps/fr/{praticiens|listes|lieux|etablissements}-{k}.xml`, where chunk
  `k` holds the ids `[k × 20,000, (k + 1) × 20,000)`. Only indexable canonical
  URLs (`/` and France's French pages), `lastmod` = `content_updated_at`, no
  `changefreq`/`priority`. A market that opens adds its own
  `/sitemaps/{segment}/…`. A market with a rota of pharmacies on duty adds
  `gardes-0.xml`: its pages of on-duty pharmacies with a duty ahead
  ([Pharmacies on duty](#pharmacies-on-duty)).
  Fresh on the first request after an import (`sitemap` tag expired at once),
  five minutes old at most otherwise (see
  [Revalidation after an import](#revalidation-after-an-import)).
- `/robots.txt` disallows only the search page of every locale
  (`/fr/recherche`, `/fr-en/search`, `/fr-de/suche`…), `/api/`, `/{prefix}/_ui`
  and the signed-in practitioner area (`/fr/pro/tableau-de-bord`,
  `/fr-en/pro/agenda`…); `noindex` pages stay crawlable, among them the claim,
  sign-in and sign-up pages every practitioner page links to. On a practice site's own host it
  allows everything ([Practice sites](#practice-sites)).
- `X-Robots-Tag` (next.config.ts) repeats the robots meta for every page outside French
  (`/fr-en`, `/fr-de`…), search, the practitioner space, the report and removal
  forms and the card for other sites. The international home has none: it is indexed.
- The import blocks a run (`integrity.orphans`, approvable) when an indexable
  practitioner is listed on no listing page.

## Metadata and structured data

- `pageMetadata` (`src/lib/seo.ts`) gives every public page its title (60
  characters at most when possible, brand suffix; a practitioner's title drops
  the brand before the commune, `withoutBrand`, so namesakes of one specialty
  keep distinct titles), description (155), absolute
  self canonical, robots (`robotsFor`: only French indexed in v1) and
  complete Open Graph and Twitter cards (Next.js replaces a parent's
  `openGraph` instead of merging it). hreflang only between indexed pages: the
  two homes print the same pair, `fr-FR` → `/fr` and `x-default` → `/`
  (`homeAlternates`); other pages have none while the other locales are
  `noindex` and France is the only market.
- No text promises a phone where there is none (#284, `src/lib/phone-reach.ts`).
  A page's description names a phone only when the page shows one; a listing's
  and the search's only when most of the places they list have one; a hub's
  when most of the listing's pages do (`getPhoneCoverage`, by listing). The
  home's last step reads the share of the market's pages with a phone: "call"
  from half of them on, unless a kind of place holding a tenth of the pages
  has none (Latvia's hospitals and GP practices beside its pharmacies); "call
  where a number is given" from one in twenty; otherwise the address and the
  way there (Slovenia, Croatia, Lithuania). The catalogs select on `phone`
  (`yes`, `no`) and `phones` (`most`, `some`, `other`). Measured on the live
  sources (December 2026): Latvia 803 of 1,174 pages, its 293 GP practices
  without any; Estonia 468 of 1,984 (pharmacies only); Czechia 15,244 of
  33,193 (594 of 2,528 pharmacies, the others printing a chain's head office);
  Slovenia, Croatia and Lithuania none, their lists having no phone column; Denmark none of
  542 pages (#295), the Medicines Agency's list having no phone column either, so its home
  points to the address and the way there; Slovakia 1,593 of 5,252 (#296), a fixed line
  only: the 581 mobile numbers its registers print are never read, so its home says "call
  where a number is given"; Iceland 116 of 120 (#294), its Medicines Agency's lists giving a
  phone for almost every place; the United Kingdom 43,412 of 60,218 (#325), a fixed line from
  the care regulators' lists, none for England's and Wales's 6,468 opticians (NHS England's
  optical list has no phone column), so only Northern Ireland's opticians' listings promise one;
  Italy 1,248 of 31,185 (#331), its first phones, all from regional lists (Tuscany's pharmacies,
  Lombardy's hospitals, Trento's, Bolzano's consultori and Calabria's places, fixed lines only),
  so its home promises no call, while Trento's and Calabria's listings, most of whose places
  have a phone, do. France's Ameli phones count as the pages show them.
- One JSON-LD `@graph` per page (`src/lib/structured-data.ts`, typed with
  `schema-dts`), with `@id`s made of the canonical URL and a fragment:
  `IndividualPhysician` (doctors), `Dentist`, `Person` with `hasOccupation`
  (midwives, ISCO-08 2222; nurses, 2221, as a `CategoryCode`), their places
  (`PhysiciansOffice` for a doctor's office, `MedicalBusiness` for another
  profession's, `MedicalClinic`, `Hospital`, an establishment sharing its own
  page's `@id`; a French establishment of FINESS+ by its kind, #323: `Pharmacy`,
  `DiagnosticLab`, `Hospital`, `MedicalClinic`, an EHPAD a `MedicalOrganization`, as
  schema.org has no nursing home), `BreadcrumbList`, `ItemList` on listings and hubs, and on the
  homes (`/`, `/fr` and the other locales' homes) the same `WebSite` and
  `Organization` (`src/lib/site-entities.ts`: `@id`s on the site root,
  `{origin}/#website` and `#organization`, logo `/brand/apercura-logo.png`, `sameAs` the
  source repository; nothing in them depends on the page's language, and no
  `SearchAction`). Every other page's `WebPage` is `isPartOf` that `WebSite`.
  `medicalSpecialty` only takes the schema.org enumeration;
  `ReserveAction` only when booking is open; photo, website, languages and
  opening hours only from the owner; never a rating or a review.
- Open Graph: a static image per locale, printed in the page's language from
  its catalog (`OgImage`), with its text alternative (`og:image:alt`,
  `twitter:image:alt`) from the same catalog: the directory's in every locale
  (`/og/annuaire.png` in French, `/og/{segment}.annuaire.png` in the others,
  `gb.annuaire.png`, `fr-en.annuaire.png`, `ch-fr.annuaire.png`), and one per
  profession of France's register in France's languages
  (`/og/{medecin|chirurgien-dentiste|sage-femme|infirmier}.png`,
  `/og/fr-en.medecin.png`…). `src/lib/og-files.ts` names them,
  `src/app/og/[image]` prerenders them at build time as palette PNGs (about
  15 to 21 KB). `twitter:image` is the page's first `og:image`. Site
  icons `/icon.svg` (the favicon, light or dark with the browser's scheme),
  `/icon/{48,192,512}`, `/apple-icon`, the manifest's maskable
  `/brand/apercura-maskable-{192,512}.png` and `/manifest.webmanifest` (the
  logo: DESIGN.md, "Logo").
- Practitioner pages have their own card, `/og/praticien/{slug}.png`
  (`src/app/og/praticien/[file]`, `src/server/og/practitioner-image.tsx`,
  drawn by `src/server/og/card.tsx`),
  listed first with the profession's image as the fallback: 1200 × 630, the
  name, the profession or specialty, the commune, the RPPS number and the
  Apercura lockup, graphite ink on white paper (the site's own contrast pairs),
  in the page's language: the market's own under the page's segment
  (`gb.{slug}`), another of the market's locales under its own segment
  (`fr-en.{slug}`, `ch-fr.{slug}`). The photo only when the owner published one
  on the page. Fonts are static Allo cuts vendored in `apps/web/src/fonts/allo/og`
  and, for Greek, which Allo does not draw, Noto Sans cuts in
  `apps/web/src/fonts/noto-sans/og`: read on disk, never fetched.
  The PNG is cached (`"use cache"`) per language with the page's tags (`practitioner:{id}`,
  `practitioner:*` and those of its commune and listing), so an import or an
  owner's edit renders it again; an unknown, malformed or withheld page answers
  404.
- Establishment pages have their own card the same way,
  `/og/etablissement/{slug}.png` (`fr-en.{slug}` in English…): the name, the
  kind, the commune and the FINESS number, cached as the page is (the site's
  tag, weekly).
- Opening hours: `openingHoursSpecification`, only from what the owner states
  ([below](#opening-hours-and-absences)): one specification per range with the days that share it
  (a day that ends at midnight closes at 23:59), one per announced absence, closed from 00:00
  to 00:00 between `validFrom` and `validThrough`, and, for the next 14 days, one per public
  holiday the place closes on and per day it closes by exception (the same dated closure), and one
  per range of special hours, valid that day only. Not on a place with an establishment page (one
  practitioner's hours there are not the establishment's) nor on a `MedicalOrganization`, which
  schema.org gives none.

## Opening hours and absences

The owner of a claimed page states them at `/pro/horaires` (permission `page: update`), and they
show once the page is published:

- **Opening hours**, per place (`directory.practitioner_opening_hours`): at most four ranges a
  day, "by appointment only" and a note of 200 characters. The page prints the seven days in the
  place's facts, a day without hours as closed, and a place without any among what is not provided.
  Each range may say what it is for (`kind` in the week's JSON): by appointment at the place (the
  default, never stored, so a week saved before kinds existed reads as before), walk-in, home
  visits or video. Once one range of a place is not the default, every range of the place says
  its kind.
- **Public holidays**: `closes_on_holidays` (default: yes) shows the place closed on them. They
  are computed in `@apercura/core/holidays`, with no list to keep and no network: France's eleven
  days (Easter Monday, Ascension and Whit Monday from Easter), Good Friday and 26 December in
  Alsace-Moselle (departments 57, 67, 68), and the abolition of slavery in each overseas
  department on its own day (971 27 May, 972 22 May, 973 10 June, 974 20 December, 976 27 April).
  Other markets have none yet, and their owners are not asked.
- **Special hours** (`directory.practitioner_hours_exceptions`): one day at one place, from today
  to a year ahead, with its own ranges (and kinds) or closed, and a note. Each hangs on the place's
  opening hours (on delete cascade), so releasing a page or purging a practitioner takes them too.
- **The next days, by date**: under the week, the page prints the next 7 days, then 7 more behind
  a disclosure (`<details>`, no script), as a description list: "lun. 21 déc." (in full for a
  screen reader) and the day's status in words, its ranges (also spoken as "from 09:00 to 12:30")
  and, on a day a published replacement covers, the locum's name, linked to their page while it
  is online. One function decides each day, `weekView` in `@apercura/core/schedule`, first rule
  wins: an absence (unless a locum replaces that day: the place keeps its hours), an exception, a
  public holiday the place closes on, then the week. The reader (`src/server/schedule/read.ts`)
  computes the 14 days in the place's time zone; the practitioner page, a structure's page, the
  practice site (not its export, which nobody refreshes), the structured data and the MCP server
  read them.
- **Absences** (`directory.practitioner_absences`): whole days, at one place or every place, with a
  note. The page announces one 30 days before its first day, above everything else: its dates, the
  note, and the market's emergency numbers (`src/lib/emergency-numbers.ts`). Result cards say
  "Away until {date}" while every place is covered. The MCP server's `get_page` gives the same.

Nothing shows for an unclaimed or unpublished page, nor of a place the owner hid; and the page
never says whether a place is open now, nor which of its days is today, since it is cached and the
reader's clock is not the place's. The rules are in `@apercura/core/schedule`; one reader (`src/server/schedule/read.ts`)
serves every surface.

They are never derived from the booking agenda: its weekly windows (`care.availability_rules`) are
when patients may book online, for some appointment types, between two dates, not when the practice
is open. The other way round, an absence closes its days to online booking unless the owner unticks
it: `src/server/booking/availability.ts` reads it as a closed exception, for the times offered and
for the one a request asks for. A day the opening hours close by exception does the same, always;
special hours on a day change nothing in booking, whose own rules say when it offers times, and
public holidays neither: an agenda closes on them through its own exceptions. Appointments already taken stay; the editor counts them and links
to the agenda.

**Cached apart from the page's read model.** The import's circuit breakers count the pages whose
payload changes, and an absence changes what shows with the day, so neither table is in
`directory.practitioner_pages`. The queries (`src/server/queries/schedule.ts`) take the tag
`schedule:{id}`. An edit expires it at once, with `practitioner:{id}`; then `jobs:tick absences`
sends it through `/api/revalidate` on the day an absence is announced, starts or ends in its
place's time zone, and writes what the pages were told (`displayed_phase`) only once the app took
every tag, so a run repeats nothing and a failed one is made again. The same job expires, at
midnight in each place's time zone, the pages that print its days by date (`displayed_on` on the
opening hours, written the same way). An entry that holds an absence also lives an hour only, and
a page's none past the next midnight of its places, for an installation without
`REVALIDATE_SECRET`.

## New patients

The owner of a claimed page also states at `/pro/horaires` whether they take new patients, place
by place (`directory.practitioner_new_patients`): yes, a waiting list, or no; a general
practitioner in France says whether yes includes being the patient's family doctor (médecin
traitant). It is a dated fact, free and the same for everyone: it never changes an order.

- **Dated.** The page, the result cards and the MCP server print it with "Stated on {date}", the
  last day the owner confirmed it ("Confirm today" states the same again). After 90 days without a
  confirmation it shows nowhere; the owner still sees it in the editor.
- **Where it applies.** Not for the places that hold no list of patients (pharmacies, hospitals,
  nursing homes, laboratories…), nor in Slovenia, whose health insurer publishes the fact doctor by
  doctor: that list stays the only source there. The rules are in `@apercura/core/new-patients`.
- **Online booking is another matter.** An agenda's own setting says who may book online. Neither
  changes the other; the editor says so when a place's open agenda does the opposite of what its
  owner states.
- **The search filter** (`nouveaux=1`) is a plain link over the results, so it works without
  JavaScript, and combines with the kind of care, the place, the postcode and "near me". It keeps
  those whose statement is "yes" at the place searched, and shows that place. The same line says
  how many practitioners of the search have stated anything, and an empty answer says that the
  others may take new patients too. The link is not shown while nobody in the results has stated it.
  Without the filter nobody is hidden or moved. A search with it stays at `/recherche` (never
  indexed) where it would otherwise lead to a hub or a listing page; listing pages link to it
  (`nofollow`).

Cached as the hours are, apart from the page's read model, and never longer than the statement has
left. `jobs:tick new-patients` writes to the owner once, 14 days before the 90 are over, one e-mail
for every place due: its button opens the editor, and opening it confirms nothing, so a mail
scanner cannot. Then it expires the pages of the statements that lapsed (`reminded_at`,
`lapsed_at`: a run repeats nothing, and what failed is tried again).

With `FEATURE_NEW_PATIENT_ALERTS`, a town's listing, an empty search and the page of somebody who takes
nobody also link to a form that asks to be told who starts to take new patients nearby:
[new-patient-alerts.md](./new-patient-alerts.md).

## Announcements

With `FEATURE_ANNOUNCEMENTS`, the owner of a claimed page in France, or a member of their team
with the permission `page: update`, posts short practical notices at `/pro/horaires`: a move, how
to leave a message, a heat wave, when to call 15. They are stored in
`directory.practitioner_announcements`; the rules are in `@apercura/core/announcements`.

- **What one holds.** A kind (`info`, `closure` or `urgent`), a title of 80 characters, a text of
  600 and two dates: the first and last day it shows, at most six months apart. The text knows
  only paragraphs, line breaks, `**bold**` and links `[label](target)` whose target is an `https`
  address or a path on the same site; anything else is refused (HTML, entities, other links), and
  a link the renderer still finds unsafe stays plain text. It is parsed into a small tree and
  printed by React or the practice site's escaping template, never as HTML.
- **At most five active** (not yet ended) per practitioner, counted on the server under the
  practitioner's lock, so two editors cannot post a sixth at once. Edits are rate-limited per
  organization (30 an hour) and written to the audit log (`announcement.create`, `.update`,
  `.delete`, with the practitioner's id only).
- **The editor** offers four templates in the market's language, a live preview, and recalls that
  this space is for practical information only: no advertising, no medical advice. Only the
  practice's own page has them, not a structure's.
- **On the page**, once it is published, the urgent ones come first as a banner, under an absence
  notice; the others form the section "Information from the practice" at the top of the main
  column. Pinned ones come first, then the most recent start. Dates are printed only when useful:
  a closure says from when to when, a notice shorter than a month says until when, a longer one
  says nothing. The block ends with a link to the report form (`/signaler`) and says the owner
  wrote it; links in the text are `ugc nofollow`.
- **On the practice site**, the same banner above everything else and a section after the welcome
  text, with relative links made absolute (`src/server/practice-site/view.ts`, `document.ts`).
- **Not elsewhere, for now:** search results, the button and card for other sites, the MCP server,
  sitemaps and the structured data ignore them.

Cached as the hours are, apart from the page's read model, under the tag `announcements:{id}`
(`src/server/queries/announcements.ts`): an edit expires it at once with `practitioner:{id}`; then
`jobs:tick announcements` sends it through `/api/revalidate` on the day one starts or ends in its
place's time zone (`displayed_phase`, as for absences), and deletes them 90 days after their last
day. An entry that holds one that changes with the day lives an hour only. Releasing or erasing a
page deletes them; the account export includes them.

## Button and card for other sites

`/pro/partager` gives the owner of a published page two pieces of HTML for their own site, each with
its preview (`src/lib/widget.ts`, `src/server/widget.ts`). Both are the same for everyone and free,
and neither has a script, an image, a cookie or a tracking parameter:

- **The button**: a link whose style is inline and `!important`, so that the other site's
  stylesheet cannot undo it (the spacing of the text aside, which a visitor may widen: WCAG 1.4.12).
  It reads "Book an appointment" and opens the booking panel of the page (`?rdv=1`) when online
  booking is open, else "See my practice page".
- **The card**: an `<iframe>` of `/{prefix}/widget/praticien/{slug}?theme=light|dark|auto` (`auto`,
  the default, follows the visitor's device), lazy, without a referrer, 480 px wide at most and of a
  fixed height, since a frame cannot size itself without a script. It shows the name, the
  profession, the main place's address, the absence running there or the day's opening hours, the
  next free time when booking is open, and one link to the page in a new tab. Booking never happens
  in the frame: no page it leads to may be framed ([security review](security-review.md)).

The card is a route handler that answers one HTML document with its own inline style: no React, font,
stylesheet or JavaScript to load on somebody else's page. Its language is its prefix's. It names the
weekday of the hours rather than saying "today", as a shared cache may serve it past midnight.

It reads the page's own cached queries, with the same tags and the same Cache-Control, so whatever
changes, hides or removes the page does the same to the card. Only a claimed and published page has
one: any other (unknown, unclaimed, unpublished, withheld, removed) answers the same 404, a small
frame that says the page is not available and names nobody. A former name answers 308.

Its visits are not counted: without a script nor a cookie one visitor is not told from another, and
a shared cache hides them.

## Pages managed by their structure

With `FEATURE_STRUCTURES` on (off by default), the person in charge of a French health centre
(_centre de santé_) or multi-professional practice (_maison de santé pluriprofessionnelle_) claims
the establishment page the directory made from FINESS+, then manages it with their team at
`/pro/structures`. The other kinds of establishments cannot be claimed.

**The structure owns its page like a practitioner owns theirs.** An establishment of FINESS+ is a
row of `directory.practitioners` (scheme `FR-FINESS`), so its claim, its profile, its opening hours
and closures and its team are the same tables and the same code. What differs is in
`src/server/structures/`. A structure is an organization whose page is an establishment: the
procedures of practices (photo, statistics, practice site, replacements, removal of the page) refuse
it by default (`memberProcedure`, `src/trpc/init.ts`). With `FEATURE_BOOKING` on too, a structure can
also run the agenda a practitioner has there, with their agreement: [structures](./structures.md).

**The claim** starts from the FINESS number, never from a name. One way only: a document that names
the person in charge or their mandate, and a call by an administrator to the number of the register,
FINESS+'s or else the one the Assurance Maladie's list of health centres gives for the same FINESS
number. With `FEATURE_CLAIM_BY_POST`, a code posted to the structure at the register's address can
stand for the call ([claim-by-post.md](./claim-by-post.md)). No claim is approved automatically, and
a structure nobody can call nor write to that way cannot be claimed: the page says so before any
document is sent. A contest follows the same way; if it is accepted, the former team and its open
invitations are removed, the page keeps its content, and no account is frozen.

**Two roles.** The owner decides everything. The people they invite (the `practitioner` role,
shown as "page manager") edit the page, the hours and the closures, nothing else. The owner can hand
the structure over to one of them, or close it: the page then goes back to the register's facts. An
establishment that leaves FINESS+ is removed at the second import without it, claimed or not, like any
other: what the structure stated is kept, and shown again if the register lists it again.

**What the structure states** is shown apart from the register's facts, "stated by the
establishment", with the date of its last change: a presentation, its opening hours (in the
structured data too) and closures, a phone number, a web site, the languages spoken and the access.
The phone number it states replaces the register's on its own page only; listings and search results
keep the register's. A structure has no photo, fees nor statistics.

**The professionals it presents** (`directory.structure_professionals`) are practitioners whose page
is claimed. The structure invites one by RPPS number; the owner of the page accepts or declines, and
either side ends it at any time. Only accepted links are shown, on both pages, and "book" is a link
to the practitioner's own booking panel. The link alone gives the structure no access to the
practitioner's page, agenda or figures. Someone who declined or left is not asked again by the same
structure for 90 days. The practitioners listed from the register's addresses stay as they are.

## Practice sites

With `FEATURE_PRACTICE_SITES` on (off by default), the owner of a claimed and published French
page can make a small web site of it: free, the same for everyone, downloadable. Nothing changes on
their Apercura page, and no listing or result says who has one.

**What is stored** (`directory.practice_sites`, one row per page) is what the owner chose and
nothing else: the address, one of four looks, the order of the sections and which are shown, a
welcome text, and the facts of the legal notice (publisher, address, SIRET if there is one), which
they confirm before publishing and again after changing one. Everything else is read from the live
page, its [opening hours and absences](#opening-hours-and-absences) at each visit, and goes through
the same words as the page (`src/server/practice-site/view.ts`). The address is 3 to 63 lower-case
letters, digits and single hyphens; words that could pass for the instance, an authority or an
emergency service are refused (`@apercura/core/practice-site`). Changing it frees the former one at
once.

**Two pages**, the home and the legal notice, one stylesheet, the photo and two font files
(`src/server/practice-site/paths.ts` lists them; there is nothing else). `document.ts` writes the
HTML from templates that escape every value: the same code serves visitors, the owner's preview
(`/api/pro/site/{organization}/preview`) and the download. No script, cookie, tracker nor third
party, hence no consent banner: the policy is `default-src 'none'`, with the site's own style,
image and fonts. The structured data is the page's, limited to what the visible sections print.
The booking button is a link to the Apercura page and shows while online booking is open.

| Address                          | Search engines                                 | Served when                       |
| -------------------------------- | ---------------------------------------------- | --------------------------------- |
| `/site/{address}`                | `noindex`, no canonical                        | `FEATURE_PRACTICE_SITES` is on    |
| `https://{address}.{domain}/`    | Indexable, canonical on itself, own robots.txt | `PRACTICE_SITE_DOMAIN` is set too |
| `/api/pro/site/{organization}/…` | Never: its owner, signed in with two factors   | `FEATURE_PRACTICE_SITES` is on    |

On a host of `PRACTICE_SITE_DOMAIN` the proxy (`src/proxy.ts`) rewrites the site's own files to
these routes and answers 404 to every other path, API and assets included, before anything else
runs. It sees the API there through a second matcher, for hosts of three labels or more, as the
domain is only known at run time; on any other host it lets the API and assets through untouched.

**Down at once.** The page's content comes from its own cached queries, expired by the same tags as
the page, but whether there is a site is never cached, by the server nor by browsers
(`no-cache`): `read.ts` asks the database on every request whether the site is published, its page
claimed, published and not withheld, and its publisher still an owner of the practice that holds
it. Unpublishing, withdrawing the page, a removal request being checked, a claim that no longer
stands, a page that changes hands, the closure of the practice or the deletion of the account all
answer the same 404 from the next request. The row goes with the account, the practice and the page
(`account/service.ts`, `booking/closure.ts`, `purge_suppressed_practitioners`), and is in the
account's export.

**The download** (`/api/pro/site/{organization}/export`, ten an hour) is a zip of the same pages
with relative links, the fonts and their licence, `robots.txt` and a `README.txt` on hosting it.
Without structured data nor a canonical, since its address is not known. The host in its legal
notice is left to fill in. The same site gives the same bytes: no date, files in a fixed order,
stored without compression (`zip.ts`). It is a copy: later changes of the page are not in it.

## A town's list for other sites

`/{prefix}/widget/commune/{department}[/{town}]?theme=light|dark|auto` is an `<iframe>` a town hall,
an intercommunality, a tourist office or anyone else puts on their own site, free and without an
account: the health professionals of the town. It is built as the card above is
(`src/lib/town-widget.ts`, `src/server/town-widget.ts`): one HTML document without a script, a
cookie, a font or a form, `noindex`, from 320 px wide. In every market and locale it shows, in
this order:

- the emergency numbers (`DUTY_INFO`);
- the directory's lists there with their counts, in the order of the town's page, the first eight
  shown and the others behind a disclosure;
- the pharmacies on duty exactly as the market's own pages may say it: the rota at the time of the
  request, with its source, where one covers the place; elsewhere that Apercura does not receive it,
  and the official channels to ask;
- a link to the town's page and the registers the lists come from, with the data page.

No practitioner is put forward (the only names are those of the rota). Links open a new tab.

The slugs, the redirects (308, the theme kept) and the 404 are those of `/annuaire/…`, in each
language's own slugs (`/ch-it/widget/commune/ginevra`): Paris, Berlin or Vienna is its department's
frame, and an arrondissement has one. A place without a practitioner, whose page is a 404, has a
frame that says so and leads to its department's page. It reads the cached queries of the town's
pages, with their tags; its Cache-Control is the public pages', or the minute of the duty pages in a
market with a rota.

`/sur-votre-site` (a path in each language, in every market's sitemap) prepares the code: the place,
the colours, the language among the market's, a preview, then the frame and a plain link to copy for
a site that accepts no frame. The form loads once the page is displayed; `search.townEmbed` (public,
rate limited as the suggestions are) writes the snippets on the server. `?lieu={id}` preselects the
place: every directory page of a place links there, and every footer to the page itself. Those are
plain `<a>` links, loaded in full: this page alone among the public ones has `frame-src 'self'`, for
its preview, and a client navigation would keep the policy of the page it started from.

## Client JavaScript

Public pages are Server Components; their interactive parts are islands. The
root layout passes only the `Site` and `LocaleSwitcher` messages to the
client: an island gets its own namespaces from `<ClientIsland>` (the whole
catalogue would be serialized into every page), and wraps itself in
`<TRPCReactProvider>` when it calls the API. `ProShell` and `AuthFrame` give
the practitioner space the API client and, per page, only the namespaces its
client components read (`PRO_MESSAGES`, checked against the pages' imports by
`pro-messages.test.ts`). The booking panel loads its API client with itself, on
demand.

Budgets: `e2e/performance.spec.ts` bounds the first-load JavaScript a page adds
to the framework runtime (60 KB gzip on practitioner and listing pages) and the
HTML of the sign-in and sign-up pages (80 KB gzip, without the legal pages' text);
`bun run lhci` (Lighthouse CI, mobile emulation, run by the e2e job) checks
LCP ≤ 1.8 s, CLS ≤ 0.05, TBT ≤ 200 ms, SEO 100 and accessibility ≥ 95.

## Canonical host and former domains

In production the proxy answers a permanent redirect (301 for GET and HEAD,
308 otherwise, so a form keeps its method and body) from any other host (www.,
the hosting provider's domain) to the same page on `APP_URL`, moved to the
current scheme on the way (`/annuaire` → `/fr/annuaire`) in one hop, query
kept. The former hosts listed in `LEGACY_HOSTS` (production:
`apercura.fr,www.apercura.fr`) redirect everything a crawler or a shared link
reaches, not only pages: robots.txt, the sitemaps, the Open Graph images,
security.txt, the icons; and their home `/` goes to France's (`/fr`), while an
unlisted host's home goes to the international one (`www.` of the canonical
host is treated as the same site). API routes are never redirected (the proxy
does not run on them: it would buffer upload bodies), so calendar feeds
subscribed on apercura.fr keep answering there. Loopback hosts are left alone
(health checks). Set `CANONICAL_HOST_REDIRECT=false` to disable it all, and
`TRUSTED_PROXY_COUNT` behind a proxy so `X-Forwarded-Host` is read.

## SEO checklist

Audit of production (https://apercura.org) on 25 November 2026, after the first
national import (#104): about 180 read-only requests with a browser user agent,
under two per second. Rerun it before a market opens or after a change to the
routes, the metadata or the structured data.

### How

- **Pages**: the server HTML (what crawlers get) of `/`, `/fr`, `/fr-en`, a
  practitioner of each profession (doctor, dentist, midwife, nurse, a
  specialist), listings at department (`/fr/medecin-generaliste/75-paris`, 4,375
  practitioners) and commune level, page 2 and the last page of a big listing,
  a one-practitioner listing, place hubs (department, commune, `/fr/annuaire`), a
  specialty hub, an establishment, the legal pages and `/fr/pro`: status,
  title, description, canonical, robots meta and `X-Robots-Tag`, hreflang, Open
  Graph and Twitter tags, icons, the h1 and where each tag sits (in `<head>`).
- **Structured data**: every JSON-LD block, parsed and checked against the
  schema.org vocabulary (`schemaorg-all-https.jsonld`: types, properties in the
  domain of their type, enumeration members in the range of their property,
  `@id` references), then with `@adobe/structured-data-validator` (schema.org and
  Google's rich result rules) on the same HTML. Both run locally, nothing is
  sent to a third party. Google's rules per type: `BreadcrumbList` (eligible),
  `Organization` (logo of at least 112 px, crawlable), `WebSite` (site name, on
  the home page), `LocalBusiness` subtypes (name and address), and no review or
  rating markup anywhere.
- **Crawlability**: `/robots.txt`, the sitemap index and one chunk of every kind
  (XML well-formed, at most 50,000 URLs and 50 MB, `lastmod` as `YYYY-MM-DD`,
  `&` escaped, lowercase URLs), the 33 practitioner chunks for the name
  statistics below; status of unknown, malformed and redirected URLs; the
  former domain over HTTP and HTTPS, with and without `www.`.
- **Performance**: Lighthouse 13 (mobile emulation, simulated throttling) on the
  Paris generalists listing and two practitioner pages.
- **Metadata at scale**: the title templates reasoned over the real names of
  the 393,846 indexed practitioners (from the sitemaps) and the commune names
  of the place hubs.

### Results

| Check                                                                       | Result                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| JSON-LD is valid schema.org on every page type                              | Pass: no unknown type or property, no out-of-domain property, no validator error or warning; `practicesAt` and `occupationalCategory` are still `pending` terms                                                                |
| No review, rating or comparison markup                                      | Pass                                                                                                                                                                                                                           |
| `WebSite` and `Organization` on the site's home page                        | **Fixed**: only on `/fr`; `/` (the home page Google reads the site name from) had a `WebPage` pointing at an undefined `/#website`                                                                                             |
| Same `@id`, same entity                                                     | **Fixed**: `/#website` had a different `description` and `inLanguage` on each locale's home                                                                                                                                    |
| `SearchAction`                                                              | **Removed**: Google retired the sitelinks search box in November 2024, and its target (`/fr/recherche`) is disallowed in robots.txt                                                                                            |
| Place types                                                                 | **Fixed**: a nurse's, midwife's or dentist's office was a `PhysiciansOffice` ("a doctor's office"); now a `MedicalBusiness`                                                                                                    |
| Title, description, canonical, robots, OG/Twitter, icons, manifest          | Pass on every page type: one of each, in `<head>`, self canonical, absolute URLs, `og:image` 1200 × 630 PNG                                                                                                                    |
| Unique titles at scale                                                      | **Fixed**: 7 % of indexed practitioners share their name with another; the commune told them apart in only 28 % of generalists' and dentists' titles (60 characters with the brand). Dropping the brand first keeps it in 78 % |
| hreflang / `x-default`                                                      | Pass: `/` and `/fr` print the same reciprocal pair; nothing elsewhere while other locales are `noindex`                                                                                                                        |
| Other locales                                                               | Pass: `noindex, follow` in the meta and `X-Robots-Tag`, self canonical, out of the sitemaps                                                                                                                                    |
| Sitemaps                                                                    | Pass: index of 47 files, chunks of at most 20,000 URLs (largest 12,000, 1.3 MB), valid XML, `lastmod` from the content hash                                                                                                    |
| robots.txt                                                                  | Pass: only search, the API, `_ui` and the signed-in practitioner space; no `noindex` page linked publicly is hidden                                                                                                            |
| Unknown slugs (bad RPPS, unknown RPPS, listing, place, establishment, page) | Pass: real 404 with `noindex`; page `1`, a trailing slash, capitals, an old name answer 308                                                                                                                                    |
| Withheld page (removal request being checked)                               | **Fixed**: answered 200 with `noindex, nofollow` and a notice; now a 404 like an unknown page                                                                                                                                  |
| Internal links that redirect                                                | **Fixed**: every Paris listing linked the Paris city (`/{listing}/75-paris/paris`), which answers 308 to the listing itself                                                                                                    |
| Thin listings                                                               | Pass: below 3 practitioners `noindex, follow` and out of the sitemaps (hysteresis down to 2)                                                                                                                                   |
| Pagination                                                                  | **Fixed** (#112): the last of 219 pages was 218 clicks from the first, through `noindex` pages; now any page is at most 3 clicks away, and every page of an indexable listing is indexable ([below](#listing-depth))           |
| Former domain                                                               | Pass over HTTPS: one 301 to the new URL, path and query mapped. Over HTTP, two hops (see below)                                                                                                                                |
| Core Web Vitals (Lighthouse, mobile)                                        | Pass: performance, accessibility, best practices and SEO 100 on all three pages; LCP 1.2–1.3 s, CLS 0, TBT 10–60 ms, about 370 KB transferred                                                                                  |

### Listing depth

A listing is in alphabetical order, 20 practitioners a page: the Paris
generalists (4,375) fill 219 pages. With previous and next links only, the
last page was 218 clicks from the first. Two changes (#112):

- **The pager** (`pager` in `packages/core/src/pagination.ts`, drawn by
  `Pagination` in `apps/web/src/components/listing.tsx`) links, besides the
  previous and next pages, to every page of the current block of ten, then to
  the first and the last page and to the round pages of the larger blocks: from
  page 187 of 219, pages 180 to 189, then 1, 100, 110… 190, 200 and 219. Any
  page is then at most `digits(pages)` clicks from any other: 3 below 1,000
  pages (20,000 practitioners), e.g. 1 → 100 → 180 → 187, with at most 30
  numbered links. `pagination.test.ts` checks the bound by a breadth-first walk
  of the pager's links for every listing size up to 1,200 pages, and
  `e2e/pager.spec.ts` walks the largest listing of the fixtures through its
  pager and its indexable pages only. A `<nav>` named "Pages de la liste", the
  current page as text with `aria-current="page"`, every number read as "Page
  12", 44 px targets, plain links (no JavaScript); the numbered links are not
  prefetched (two dozen pages on every view).
- **Every page of an indexable listing is indexable** (`index, follow`, each its
  own canonical; pages 2+ were `noindex, follow`). Google asks for exactly that
  (a canonical per page, never page 1 for all), and it stops following the links
  of a page that stays `noindex` for long: practitioners past page 1 of their
  commune or arrondissement (most of those of a big town) would then be known
  from the sitemaps alone, with no internal link from an indexed page. A page
  2+ has a title of its own ("…, page 12") and a description naming its first
  and last practitioners ("Page 12 sur 219, de … à … : …"). Thin listings keep
  their rule: below three practitioners every page is `noindex, follow`.

Together: every indexable practitioner is in a sitemap and listed on an indexed
listing page, itself at most 3 clicks from that listing's first page, which the
sitemaps and the place hubs list. Pages 2+ stay out of the sitemaps (a sitemap
lists the entry points; the pager reaches the rest) and so out of the cache
warm-up, which walks the sitemaps: a crawler may render one cold, as it already
could. Splitting big listings into indexable sub-listings by name ("A–C") was
weighed and left out: the arrondissements and communes already split the
department listings by place, and slices of the alphabet would add
near-duplicate pages without a query of their own.

### Recommendations (not done)

- **HTTP on the former domain** (low): `http://apercura.fr/…` answers a 301 to
  `https://apercura.fr/…` from the hosting proxy before the app's 301 to
  apercura.org. Routing plain HTTP of the former hosts to the app too would make
  it one hop.
- **Exact namesakes** (low): two practitioners of the same name, specialty and
  commune still share a title and description; adding the street to the
  description would tell them apart.
- **Pending schema.org terms** (info): `practicesAt` and `occupationalCategory`
  are still in schema.org's pending area; no validator flags them, but follow
  their status.

## Local checks

```sh
POSTGRES_PORT=5433 docker compose -f docker/compose.yml up -d postgres
DATABASE_URL=postgres://postgres:postgres@localhost:5433/apercura bun run db:migrate
DATABASE_URL=… bun run etl:fr --source-dir packages/etl/fixtures/fr --offline  # synthetic data
DATABASE_URL=… APP_URL=http://localhost:3100 bun run test:e2e  # E2E_PORT moves the servers
DATABASE_URL=… APP_URL=http://localhost:3100 LHCI_PORT=3100 bun run --cwd apps/web lhci
```

The end-to-end tests expect the synthetic fixtures (CI seeds a throwaway
PostGIS the same way); never run them against real registry data.
