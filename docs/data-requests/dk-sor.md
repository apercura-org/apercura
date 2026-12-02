# Denmark: SOR, permission to republish the health-care units of the organisation register

> Not sent. Prepared 2026-11-30 for issue #248, readdressed 2026-12-01 (#295: Denmark opened with
> the Danish Medicines Agency's pharmacies; SOR would bring every other place of care), corrected
> 2026-12-02 (#339: the merger dates and the CSV phase-out). Not legal advice. Tracking:
> [README](README.md).
> Have a native speaker proofread the Danish text before sending.

| Item              | Value                                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Recipient         | The SOR team, Sundhedsdatastyrelsen, Ørestads Boulevard 5, 2300 København S (VERIFIED on 2026-12-02); from 1 January 2027, Digital Sundhed Danmark. Check the name and address on the day of sending         |
| Channel           | Email to `sorpost@sundhedsdata.dk` (VERIFIED on 2026-12-02: the address sor-filer.sundhedsdata.dk and the SOR support page give for the SOR team); the agency's general address is `kontakt@sundhedsdata.dk` |
| Legal basis       | None needed if the files are already open: a request for written permission and the licence; in the alternative, the Danish act on the re-use of public sector information (UNVERIFIED)                      |
| Response deadline | None verified in Danish law; the Directive's fallback is 20 working days (Directive (EU) 2019/1024, art. 4(2)); the letter asks for one month                                                                |
| Redress           | None for a licence; under the re-use act, if it applies, UNVERIFIED (not read this session)                                                                                                                  |
| Language          | Danish, with the English version below                                                                                                                                                                       |

## Before sending

- **CSV phase-out.** The agency's page on the use of SOR data says: "De nuværende CSV-filsæt vil
  blive udfaset på et endnu ikke fastsat tidspunkt", and the same of the XML file sets (read on
  2026-12-02). On sor-filer.sundhedsdata.dk the "current" files are the "SOR Nuværende filer inkl.
  SHAK (SOR_SHAK)" (`sor_produktion/`). The file this letter names, `SorEntity_daily.csv`, sits in
  the other set, "SOR2 udvidede CSV-filer" (`sor2_produktion/`), which the page calls new
  ("de nye udvidede CSV-filsæt") and does not say will be phased out. That SOR2 is the
  replacement is an inference (UNVERIFIED). The letter asks the SOR team to confirm it, and
  whether the permission covers whatever distribution follows.
- **Mailbox.** `sorpost@sundhedsdata.dk` is still the SOR team's address on 2026-12-02. Check that
  it still answers on the day; if it bounces, write to `kontakt@sundhedsdata.dk` or to the address
  Digital Sundhed Danmark gives for SOR.
- **Publisher change.** Sundhedsdatastyrelsen moved its website to Digital Sundhed Danmark's
  (digitalsundheddanmark.dk) on 1 December 2026: "Du finder nu Sundhedsdatastyrelsens indhold på
  Digital Sundhed Danmarks nye hjemmeside", and the old site "lukker endeligt den 1. januar 2027".
  The agency itself goes on until the end of the year: "Digital Sundhed Danmark etableres fra 1.
  januar 2027" and "sundhed.dk, Sundhedsdatastyrelsen og MedCom ophører som selvstændige
  organisationer pr. 31. december 2026" (VERIFIED on 2026-12-02). A letter sent in December 2026
  goes to Sundhedsdatastyrelsen's SOR team; the permission should say that it stays valid for
  Digital Sundhed Danmark, which takes over the register. From 1 January 2027, address the letter to
  Digital Sundhed Danmark and check which domain and SOR address are current.
- **What is published.** SOR (Sundhedsvæsenets Organisationsregister) is published as a daily CSV,
  `https://sor-filer.sundhedsdata.dk/sor2_produktion/V1_00/data/SorEntity_daily.csv` (about 73 MB,
  answered `200` on 2026-11-30), and as XML. The download page says: "SOR og SHAK data er frit
  tilgængelige og kan downloades fra denne side" (VERIFIED). It states **no licence**, no terms of
  use and no attribution, and recommends contacting the SOR team before a first implementation.
- **"Free to download" is not "free to republish".** Without a stated licence the files cannot be
  imported ([ADR 0002](../adr/0002-multi-country.md#denmark-dk)). The letter asks for written
  permission and for the licence, not for data.
- **Units only.** SOR also holds units that are not health care (administrative units, SHAK codes)
  and units named after a person (a GP's or a specialist's practice). Only health-care units would
  be imported; a unit's name is shown as SOR gives it, and no other personal data is read.
- **Re-use act.** Denmark transposed Directive (EU) 2019/1024 by an act on the re-use of public
  sector information; its number and articles were not read this session (UNVERIFIED). The letter
  names it only as a question.

## Brev (dansk)

**Emne: Tilladelse til at genudgive SOR (Sundhedsvæsenets Organisationsregister) i en gratis,
offentlig oversigt over sundhedstilbud**

Sundhedsdatastyrelsen, SOR-teamet
Ørestads Boulevard 5, 2300 København S

Kære SOR-team

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, udgiver Apercura, en gratis, almennyttig oversigt over
sundhedstilbud med åben kildekode. Hver side viser kun faktuelle oplysninger med kilde og dato.
Der er ingen bedømmelser, ingen annoncer og ingen betalt placering. Ethvert sted kan gøre krav på
sin side for at rette eller supplere den eller gøre indsigelse mod offentliggørelsen; en
indsigelse efterkommes straks, og stedet importeres ikke igen.

**Hvad vi beder om.** Jeres side sor-filer.sundhedsdata.dk oplyser, at SOR-data "er frit
tilgængelige og kan downloades", men angiver ingen licens eller vilkår for videreanvendelse. Vi
beder om skriftlig tilladelse til at genudgive oplysninger fra den daglige CSV-fil
(`SorEntity_daily.csv`) i Apercura.

**Hvilke oplysninger.** Kun sundhedsenheder: sygehuse, almen praksis, speciallægepraksis,
tandlæger, apoteker og plejehjem. For hver enhed: navn, adresse, telefonnummer og type. Vi
genudgiver ingen personoplysninger ud over dem, en enheds navn måtte indeholde (for eksempel en
praksis, der bærer lægens navn), og ingen andre felter.

**Licens og kreditering.** Vi beder jer oplyse:

1. hvilken licens eller hvilke vilkår der gælder for SOR-filerne, for eksempel Creative Commons
   Navngivelse 4.0 (CC BY 4.0), eller om lov om videreanvendelse af den offentlige sektors
   informationer finder anvendelse;
2. hvilken kreditering I ønsker. Hver side ville angive "Kilde: Sundhedsvæsenets
   Organisationsregister (SOR), Sundhedsdatastyrelsen" (fra 1. januar 2027: "Digital Sundhed
   Danmark") og datoen for udtrækket, medmindre I ønsker en anden formulering;
3. om de udvidede SOR2-filer (`sor2_produktion`), som `SorEntity_daily.csv` hører til, fortsætter,
   når de nuværende CSV- og XML-filsæt udfases, eller hvilken udgivelse der afløser dem, og om
   tilladelsen også gælder den;
4. om tilladelsen fortsat gælder, når Digital Sundhed Danmark overtager registret den 1. januar
   2027.

Vi opdaterer data mindst ugentligt, så nedlagte enheder hurtigt forsvinder.

**Databeskyttelse.** Hvor en enheds navn indeholder en persons navn, hviler vores behandling på
legitim interesse (databeskyttelsesforordningens artikel 6, stk. 1, litra f): at hjælpe patienter
med at finde et sundhedstilbud. Vi oplyser efter artikel 14 (en meddelelse på hver side og i vores
privatlivspolitik) og efterkommer indsigelser efter artikel 21.

Vi ser frem til jeres svar inden for en måned. Hvis anmodningen afslås, beder vi om begrundelsen.

Kontakt: {{CONTACT_EMAIL}}.

Med venlig hilsen

{{PUBLICATION_DIRECTOR}}, på vegne af {{PUBLISHER_NAME}}

## Letter (English)

**Subject: Permission to republish SOR (Sundhedsvæsenets Organisationsregister) on a free public
directory of health services**

Sundhedsdatastyrelsen, the SOR team
Ørestads Boulevard 5, 2300 København S

Dear SOR team,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura, a free, non-profit and open-source
directory of health services. Each page shows factual information only, with its source and date.
There are no ratings, no advertising and no paid ranking. Every place can claim its page to
correct or complete it, or object to its publication; an objection is honoured at once and the
place is never imported again.

**What we ask.** Your page sor-filer.sundhedsdata.dk says that SOR data "er frit tilgængelige og
kan downloades" (are freely available and can be downloaded), but states no licence or terms of
re-use. We ask for written permission to republish data from the daily CSV file
(`SorEntity_daily.csv`) on Apercura.

**Which data.** Health-care units only: hospitals, general practitioners' clinics, specialists'
practices, dentists, pharmacies and nursing homes. For each unit: name, address, phone and kind. We
would republish no personal data beyond what a unit's name carries (for example a practice named
after its doctor), and no other field.

**Licence and attribution.** Please tell us:

1. which licence or terms apply to the SOR files, for example Creative Commons Attribution 4.0
   (CC BY 4.0), or whether the Danish act on the re-use of public sector information applies;
2. which attribution you want. Every page would credit "Source: Sundhedsvæsenets
   Organisationsregister (SOR), Sundhedsdatastyrelsen" (from 1 January 2027: "Digital Sundhed
   Danmark") with the extraction date, unless you prefer other wording;
3. whether the extended SOR2 files (`sor2_produktion`), to which `SorEntity_daily.csv` belongs,
   will continue when the current CSV and XML file sets are phased out, or which distribution will
   replace them, and whether the permission covers it too;
4. whether the permission stays valid when Digital Sundhed Danmark takes over the register on 1
   January 2027.

We would refresh the data at least weekly, so that closed units disappear promptly.

**Data protection.** Where a unit's name carries a person's name, our processing rests on
legitimate interest (Article 6(1)(f) GDPR): helping patients find a health service. We inform under
Article 14 (a notice on every page and in our privacy policy), and honour objections under Article
21.

We look forward to your answer within one month. If the request is refused, please state the
reasons.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}

## Sources (checked 2026-11-30, rechecked 2026-12-02)

- SOR files, the "frit tilgængelige" statement, the two file sets and `sorpost@sundhedsdata.dk`:
  <https://sor-filer.sundhedsdata.dk/>
- Daily CSV (answered `200`, 72,720,396 bytes, modified 2026-12-02):
  <https://sor-filer.sundhedsdata.dk/sor2_produktion/V1_00/data/SorEntity_daily.csv>
- Sundhedsdatastyrelsen, use of SOR data (the CSV and XML phase-out):
  <https://sundhedsdatastyrelsen.dk/data-og-registre/nationale-sundhedsregistre/sundhedsvaesenets-organisationsregister/brug-sor-data>
- Sundhedsdatastyrelsen, SOR support (`SORpost@sundhedsdata.dk`, the move to the new website):
  <https://sundhedsdatastyrelsen.dk/data-og-registre/nationale-sundhedsregistre/sundhedsvaesenets-organisationsregister/support>
- Sundhedsdatastyrelsen, Digital Sundhed Danmark (established 1 January 2027):
  <https://sundhedsdatastyrelsen.dk/om-os/organisation/digital-sundhed-danmark>
- Sundhedsdatastyrelsen, contact (address, `kontakt@sundhedsdata.dk`):
  <https://sundhedsdatastyrelsen.dk/om-os/kontakt>
- Directive (EU) 2019/1024: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L1024>
