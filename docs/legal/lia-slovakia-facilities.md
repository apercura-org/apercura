# Legitimate-interest assessment: Slovakia's facilities named after their doctor

Status: **draft of 1 December 2026, to be reviewed by a lawyer qualified in Slovakia and by the
data protection officer before the Slovak pages are promoted.** Issue
[#296](https://github.com/apercura-org/apercura/issues/296). Template: the ICO's three-part test
(purpose, necessity, balancing), the one the EDPB's guidelines 1/2024 on article 6(1)(f) follow,
as for Croatia ([`lia-croatia-doctors.md`](lia-croatia-doctors.md)) and Slovenia (the privacy
notice of `/si`).

## The processing

The Slovak directory (`/sk`) publishes one page per health facility and per pharmacy of the eVÚC
registers that two self-governing regions publish as open data: the Banská Bystrica region
(Banskobystrický samosprávny kraj, BBSK, "CC BY") and the Trnava region (Trnavský samosprávny
kraj, TTSK, CC BY 4.0). A page is a facility, never a person. But many outpatient practices are
registered under the name of the doctor who runs them, or of the sole trader who holds the
licence: "Všeobecná ambulancia pre dospelých, MUDr. …, Zvolen, (… s.r.o.)", "Ambulancia zubného
lekárstva, Hrochoť, (MDDr. …)". Their page carries that name, as the register gives it.

|               |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data subjects | The doctors, dentists, psychologists and other professionals whose name a facility's name carries: in the dry run of 1 December 2026, 1,073 of the 2,881 BBSK facilities have a title in their name (1,000 "MUDr"), 376 of the 1,857 TTSK facilities; the holder of a sole trader's facility, whose name the TTSK register often gives as the provider in brackets                                                                                                                  |
| Data          | The facility's name as the register writes it (spaces collapsed), its kind (`DRUH_ZARIADENIA`, `F_Druh_zariadenia_`), the address of the place where it operates (a place of business), the register's point, a fixed telephone line where given, and the facility's number in the register (TTSK, pharmacies) or a key derived from its provider's number, kind, name and address (BBSK)                                                                                           |
| Not processed | The professional representative (`ODBORNY_ZASTUPCA`, `F_Odborný_zástupca_`), mobile numbers (`Kontakt_Mobil`, `F_Mobil_`, `F_mobil_`, and a mobile written in the phone field: 581 left out), e-mail addresses (often private), the operator's name and address, the insurers, the opening hours, the notices and the stand-ins (`F_Zastupovanie_`, which name other doctors). They are in the layers but are never read into a row (`packages/etl/src/sources/sk/evuc.ts`, tested) |
| Source        | The two regions' ArcGIS Online layers (`licenseInfo` read on every import): BBSK "Zdravotnícke zariadenia" and "Lekárne", rebuilt every night; TTSK "Zdravotnícke zariadenia v TTSK" (data of August 2023) and "EVUC Lekárne TTSK (aktualizované)" (December 2024)                                                                                                                                                                                                                  |
| Recipients    | The public and search engines; the hosting provider in the EEA (processor)                                                                                                                                                                                                                                                                                                                                                                                                          |
| Retention     | As long as the register lists the facility: a page its layer no longer gives is counted missing, and removed after two imports that do not give it. A facility whose notice says it was closed is not listed                                                                                                                                                                                                                                                                        |
| Code          | `packages/etl/src/sources/sk/evuc.ts`, `packages/etl/src/merge-sk.ts`; rendering in `apps/web/src/app/[locale]/praticien/[slug]/page.tsx`                                                                                                                                                                                                                                                                                                                                           |

## 1. Purpose test: is there a legitimate interest?

- **Patients look for a facility.** A patient registers with a general practice, is sent to a
  specialist's practice, looks for the nearest dental practice or pharmacy. The question is "which
  facility of this kind is there near me, and where?". The regions publish their registers so that
  people can answer it.
- **Public interest in public-sector information.** The regions publish these extracts for reuse,
  under open licences, as the authorities that license these facilities. Making them findable by
  place and kind, in Slovak, serves the purpose they were published for.
- **Apercura's own interest** (a free, neutral directory) is legitimate and lawful: no
  advertising, no paid ranking, no reviews, no sale of data.

An open licence is not by itself a legal basis under the GDPR (ADR 0002, section 4): this
assessment is.

## 2. Necessity test: is the doctor's name necessary?

- **The facility's name is its name.** A practice is licensed under the name its holder chose,
  often their own; a patient sent there looks for that name, and the register prints it. The page
  cannot name the facility another way without misnaming it. A type label alone ("Všeobecná
  ambulancia pre dospelých, Zvolen") would leave several facilities of one town indistinguishable.
- **The name is shown only as the facility's name.** No page of a person, no first and last name
  fields, no profession of a person: the page says first what the facility is, by its kind's
  label, then its name as the register gives it.
- **The minimum is kept.** The professional representative, mobile numbers and e-mail addresses,
  which the registers publish, are left out: a page needs none of them, and they are personal.
- **No less intrusive way.** The registers publish no other name for these facilities; asking
  each holder for consent first would require their contact details, which the registers give
  only as private e-mail addresses and mobile numbers.

## 3. Balancing test: do the data subjects' interests override it?

| Factor                  | Assessment                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nature of the data      | Professional data in a professional capacity: the name a licensed facility trades under, and the address of its place of business, open to the public. No special category (art. 9), no data about patients.                                                                                                                                                                      |
| Reasonable expectations | A facility licensed by a region is published by that region, under its name, with its address, every night (Banská Bystrica) or as an open extract (Trnava). A holder who chose to trade under their own name can expect a neutral directory to repeat it.                                                                                                                        |
| Source                  | A public authority's own publication. Banská Bystrica's is current; Trnava's is two or three years old, which the pages say ("stav k augustu 2023"), so an outdated facility is presented as dated, not as current.                                                                                                                                                               |
| Impact                  | Low. No ranking, ratings, reviews or paid placement; neutral order. Search engines index the pages, as they index the regions' layers.                                                                                                                                                                                                                                            |
| Safeguards              | Objection at any time without giving a reason, through the removal form on every page (art. 21): the page is hidden at once, deleted after a light check, and the facility's key is kept in `directory.suppressions` so no import brings it back. Rectification at the source (the region that licensed the facility) or through the report form. Closed facilities are left out. |
| Vulnerable people       | None identified: the data subjects are professionals.                                                                                                                                                                                                                                                                                                                             |
| Children                | Not concerned (a children's practice is a facility; no patient is named).                                                                                                                                                                                                                                                                                                         |

Weighing these, the interests of patients and the public in finding a health facility by kind and
place prevail over the interests of the people a facility is named after, which the safeguards
protect, provided the conditions below hold.

## Conditions (reviewed with every change to the Slovak import)

1. A facility's name is shown as the register gives it, under its kind's label; never a page of a
   person.
2. The professional representative, mobile numbers and e-mail addresses are never stored
   (`packages/etl/src/sources/sk/sk.test.ts` and `packages/etl/test/sk-integration.test.ts` check
   it).
3. No ranking, rating, review or paid placement on any Slovak page.
4. The article 14 information is public: the privacy page (`/sk/ochrana-osobnych-udajov`), the
   data page (`/sk/udaje`) and a notice with the objection link on every page.
5. Objections are honoured at once and permanently (suppressions).
6. The import reads only the regions' current layers, and only while their items name an open
   licence.

## Article 14 information

Given publicly, not individually: the registers give no contact for a facility's holder but
private e-mail addresses and mobile numbers, which the directory never reads; collecting them to
write to each holder would mean processing more personal data than the directory needs (article
14(5)(b), disproportionate effort, with the public measures above). The founder may also inform the
Slovak Medical Chamber (Slovenská lekárska komora) and the Slovak Chamber of Dentists (Slovenská
komora zubných lekárov) when the pages open (to decide).

## Open points for the lawyer

- Confirm article 14(5)(b) with public notice for the holders of about 1,450 facilities named
  after them, and whether informing the chambers is expected.
- Confirm that the Personal Data Protection Act (zákon č. 18/2018 Z. z.) adds no condition for
  reusing a region's register about licensed professionals.
- Confirm that the Banská Bystrica items' "CC BY", read with the region's portal's "Attribution
  4.0 International", is CC BY 4.0, and that the credit printed on every page meets it.
- Confirm that a directory page carrying a doctor's name is not advertising of health services
  under Act No. 578/2004 Coll. (annex 4) and the chamber's code (ADR 0002, "Slovakia").
- Confirm the section of the Electronic Commerce Act (zákon č. 22/2004 Z. z.) the legal notice
  cites (§ 4) and the cookie rule the privacy notice cites (zákon č. 452/2021 Z. z., § 109(8)).
