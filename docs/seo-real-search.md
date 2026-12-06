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
