# Real search validation

## First run: 6 December 2026

The test is deliberately blind to the ETL's identifiers: search the public web in a
patient's language for a doctor or a practice and a city, pick a clinician confirmed
by a current professional or official provider page, then search the live Apercura
site using the same name and place (and, as diagnostics, the postcode, an unaccented
name and the name alone). Keep the individual test cases outside the public repository;
do not commit real registry records or contact details.

| Market         | External source / ordinary search                                                                                               | Live directory observation                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| France         | [Municipal provider directory](https://www.lefaouet.fr/social-seniors-sante/sante/annuaire-des-professionnels-de-sante/)        | Two family doctors' profiles were available. A same-named town produced a place choice, rather than guessing; the postcode found the right doctor (one name had two distinct profiles). |
| Austria        | Practitioner site and Vienna's published list                                                                                   | Both shortened and hyphenated names found the same Vienna clinician. The profile title dropped the city due to title length.                                                            |
| Slovenia       | [Ljubljana health centre's clinician directory](https://www.zd-lj.si/)                                                          | Name plus city and the unaccented name plus postcode found the same doctor.                                                                                                             |
| Croatia        | [Zagreb East health centre's family medicine teams](https://dzz-istok.hr/primarna-zdravstvena-zastita/opcaobiteljska-medicina/) | Name plus Zagreb failed; name alone and Grad Zagreb found the same published doctor. The primary practice address is in Zagreb, the profile title only named the district.              |
| United Kingdom | [NHS practice's current staff list](https://graftonsquaresurgery.nhs.uk/surgery-information/staff/doctors/)                     | The named GP was not found; the practice name and postcode returned its published practice page. A practice is not an individual doctor.                                                |

Five sampled individual profile URLs across France, Austria, Slovenia and Croatia returned
HTTP 200, self-canonical, `index, follow`, with `IndividualPhysician`, practice and
breadcrumb structured data and a public professional address consistent with the source.
The external search results returned the official providers and competing directories,
but no result for the sampled Apercura profiles, including site-restricted name queries.
The direct Google result page was unavailable in the test environment; these observations
are from a live web search engine, **not a Google rank report**. A site-restricted query
is not proof that a URL is absent from Google's index.

## Next measurement

- Record coverage, exact name and locality match, first result relevance, source/address
  agreement, crawlable HTTP status, canonical, robots, title and metadata/schema.
- Sample a small number of verified clinical and facility searches per market regularly,
  including a metropolitan district, rural place, accented name, postcode, a namesake
  and a market without an individual-practitioner source. Never fill coverage gaps with
  invented names or use a search result as a licence for bulk reuse.
- Keep search results non-indexable; improve the actual public canonical profiles,
  city and specialty landing pages and crawlable contextual links instead.
- In Google Search Console, verify the domain property, submit the sitemap index and
  inspect the sampled canonical URLs; compare indexed / discovered / crawled URLs and
  impressions for actual named and local-intent queries, by market, over time.
  Do not claim ranking or indexing progress without those measurements.
- Publish useful market-specific editorial content only when verified and genuinely
  helpful to readers. [Google's people-first guidance](https://developers.google.com/search/docs/fundamentals/creating-helpful-content)
  gives health information particular weight; [scaled content abuse](https://developers.google.com/search/docs/essentials/spam-policies)
  includes high-volume low-value pages. A sitemap helps discovery but does not guarantee
  ranking or inclusion ([Google crawling and indexing FAQ](https://developers.google.com/search/help/crawling-index-faq)).

## All-market facility audit (6 December 2026)

The second pass used the public production site's plain GET search form, without JavaScript:
30 named-facility queries, 20 spelling/operator/postcode follow-ups and one everyday
care-kind query for each of the 25 markets. Candidates were checked against independent
publisher or provider websites, rather than selected from Apercura. A nearby result or a
similar name is not proof of identity. The results below describe the live deployment at
the time of the audit, before the fixes made in this issue; they are not a coverage estimate.

| Market | Named facility or practice                                                                                   | Everyday care query                                               |
| ------ | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| AT     | Practice brand not searchable (registry has no practice name); named doctor found                            | General practice listing, Vienna                                  |
| BE     | Named primary care centre found                                                                              | Primary care centres, Brussels                                    |
| CH     | Hospital found under acronym, not full name                                                                  | Named doctors not covered                                         |
| CY     | Related health centre followed by unrelated pharmacies; identity not established                             | Two health centres, Nicosia                                       |
| CZ     | Polyclinic brand not established; dental service and pharmacy with similar names                             | 622 general practice facilities, Prague                           |
| DE     | Sample practice not established; hospital found in alternate query                                           | 465 general practices, Berlin                                     |
| DK     | Named pharmacy found                                                                                         | General practice not covered                                      |
| EE     | Named family practice found                                                                                  | 103 family practices, Tallinn                                     |
| ES     | Named hospital found                                                                                         | 142 health centres, Madrid                                        |
| FI     | Named centre found after its other services                                                                  | 23 health centres, Helsinki                                       |
| FR     | Initial phrase returned nearby centres; category follow-up found the correct registered facility and address | 4,450 general practitioners, Paris                                |
| GB     | Named surgery found                                                                                          | 1,142 GP practices, London                                        |
| HR     | Named health-centre doctors found without city; pre-fix Zagreb district ambiguity                            | Whole-city resolution fixed separately (#411)                     |
| IE     | Named primary care centre found; hospital ranked after pharmacies                                            | GP practices not covered as such                                  |
| IS     | Named public health centre not found; medical centre and pharmacy listings available                         | Public health centres not covered                                 |
| IT     | Named hospital found                                                                                         | Everyday outpatient-clinic singular was not recognized            |
| LT     | Named polyclinic found                                                                                       | 153 family care facilities, Vilnius                               |
| LV     | New family health centre missing; named hospital found                                                       | 110 GP practices, Riga                                            |
| MT     | Pharmacy with similar name, not the health centre                                                            | GP practices not covered                                          |
| NL     | Hospital campus found by its registered campus acronym; umbrella name incomplete                             | GP practices not covered                                          |
| NO     | Named local medical centre found                                                                             | 174 general practices, Oslo                                       |
| PL     | Multiple practices with similar names; exact identity unconfirmed                                            | Inflected family-practice phrase was not recognized as a category |
| SE     | Pharmacy returned instead of named health centre; fixed separately (#416)                                    | Stockholm region not covered                                      |
| SI     | Health-centre clinicians found through workplace name                                                        | 143 family doctors, Ljubljana                                     |
| SK     | Named polyclinic found under multiple licensed records                                                       | Bratislava region not covered by the selected kind                |

This pass motivates reciprocal institutional aliases and stronger care-kind rank, and the
French, Italian and Polish everyday aliases (the ambiguous Italian word stays local so it does not change Spanish primary-care searches) plus explicit coverage notices for GP practice in Ireland
and Malta. The results depend on source coverage; an absent facility must never be replaced
with an invented practitioner, guessed address or unrelated pharmacy.

Additional licensed candidate: Geofabrik's [Malta country extract](https://download.geofabrik.de/europe/malta.html)
of 5 December 2026 (data timestamp 21:22:02 UTC, ODbL 1.0, credit
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright)). The downloaded PBF
contained 68 named clinical nodes or ways (pharmacies excluded), of which 33 carry a street
and 19 a telephone. This is a map inventory, not a licence register: some facilities have
misleading category tags and there can be duplicate map objects. A separate import must
preserve that distinction, verify placement, deduplicate and provide a share-alike export.
A second [Iceland country extract](https://download.geofabrik.de/europe/iceland.html) with the same data timestamp contained 97 named clinical nodes or ways, including the requested public health centre; 52 have a street and 39 a phone. Both extracts remain source candidates, not authoritative lists of licensed practitioners. No map records are committed here or published by this search fix.
