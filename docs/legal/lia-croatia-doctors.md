# Legitimate-interest assessment: naming Croatia's contracted doctors

Status: **draft of 30 November 2026, to be reviewed by a lawyer qualified in Croatia and by the
data protection officer before the Croatian pages are promoted.** Issues
[#245](https://github.com/apercura-org/apercura/issues/245) (the doctors) and
[#250](https://github.com/apercura-org/apercura/issues/250) (the private practices of HZZO's lists
of institutions, named after their holders) and
[#251](https://github.com/apercura-org/apercura/issues/251) (the pharmacies, many named after
their pharmacist: "Ljekarna Ana Horvat, mag. pharm."). Template: the ICO's three-part test
(purpose, necessity, balancing), the one the EDPB's guidelines 1/2024 on article 6(1)(f) follow,
as for Latvia ([`lia-latvia-gps.md`](lia-latvia-gps.md)) and Slovenia (the privacy notice of
`/si`).

## The processing

The Croatian directory (`/hr`) publishes one page per doctor that the Croatian Health Insurance
Fund (Hrvatski zavod za zdravstveno osiguranje, HZZO) lists as contracted for general and family
medicine, preschool children's care, women's health or dental care, with the health centre or
private practice they work in and the practice's address. Since #250 it also publishes one page
per institution or private practice of HZZO's lists of outpatient specialist care (with its
diagnostics and home physiotherapy), home nursing and primary-care laboratories: those lists name
no doctor apart from the practice, but a private practice is usually named after the person who
holds it ("Specijalistička ordinacija dentalne medicine za ortodonciju Ana Horvat, dr. med.
dent.", "Z.nj. Horvat Ana", "Med.lab. Horvat Ana"), so its page names that person too.

|               |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data subjects | Doctors and dentists contracted by HZZO in those four activities: about 4,700 people in the lists of October 2026 (rows without a given name are teams, not people, and are left out). Since #250, the holders of the private practices HZZO contracts for outpatient specialist care, home physiotherapy, home nursing and laboratory diagnostics whose practice's name carries their name: most of the 123 specialists' practices, many of the 177 home nursing and 106 home physiotherapy providers and of the 35 private laboratories (lists of October 2026) |
| Data          | HZZO's doctor code (the page's key), first and family names, the activity, the name of the health centre or private practice (often the doctor's own name: "P.O. Zadro dr. Bruno - ginekolog"), the practice's address, which is a place of business. For an institution's page (#250): the practice's name as HZZO's list writes it, its code in that list (the page's key), its contracted activities, its locations and, for home nursing, its seat and the municipalities it serves                                                                           |
| Not processed | The number of insured persons registered with the doctor, the practice's status (health-centre premises, lease, own premises) and ownership, the number of surgeries, nurses or physiotherapists an institution is contracted for, any private address, e-mail address, phone number, OIB, date of birth, photograph, rating or review. The counts, status and ownership are in the files but are never read into a row (`packages/etl/src/sources/hr/`, tested)                                                                                                  |
| Source        | HZZO, "Popis doktora ugovorenih u djelatnosti …" (four XLSX lists, monthly), and since #250 "Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama", "Popis ugovorenih zdravstvenih njega u RH" and "Popis ugovorenih laboratorija PZZ-a u RH" (XLSX, monthly), under HZZO's Otvorena dozvola (verified 30 November 2026)                                                                                                                                                                                                  |
| Recipients    | The public and search engines; the hosting provider in the EEA (processor)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Retention     | As long as HZZO's lists name the doctor or the practice: a page no list gives is counted missing, and removed after two weekly imports that do not give it                                                                                                                                                                                                                                                                                                                                                                                                        |
| Code          | `packages/etl/src/sources/hr/hzzo.ts`, `packages/etl/src/sources/hr/facilities.ts`, `packages/etl/src/merge-hr.ts`; rendering in `apps/web/src/app/[locale]/praticien/[slug]/page.tsx`                                                                                                                                                                                                                                                                                                                                                                            |

## 1. Purpose test: is there a legitimate interest?

- **Insured persons choose their doctors.** Every person insured in Croatia chooses a doctor of
  general or family medicine, a paediatrician for a preschool child, a gynaecologist and a dentist
  in primary care ("izabrani doktor"). HZZO publishes these lists so that people can make that
  choice. The question is "which contracted doctor can I choose near me, and where is the
  practice?": the doctor's name is what they choose.
- **Public interest in public-sector information.** HZZO publishes the lists for reuse, under its
  Otvorena dozvola, as the public body that contracts these doctors. Making them findable by place
  and kind of care, in Croatian, serves the purpose they were published for.
- **Apercura's own interest** (a free, neutral directory) is legitimate and lawful: no
  advertising, no paid ranking, no reviews, no sale of data.

A licence that allows reuse is not by itself a legal basis under the GDPR (ADR 0002, section 4):
this assessment is.

## 2. Necessity test: is naming the doctors necessary?

- **The practice alone would not do.** A health centre (dom zdravlja) has dozens of contracted
  teams at one address; the insured person chooses a doctor, not a building. Without the names a
  person could not find the doctor they were told about, nor check that the doctor still has a
  contract there.
- **The minimum is kept.** First and family names as HZZO publishes them, the activity, the
  practice and its address. The number of insured persons is left out: a page does not need it,
  and it would invite ranking doctors by size.
- **No less intrusive way.** HZZO publishes no list of practices without names; asking each doctor
  for consent first would leave people without the directory and would require collecting contact
  details HZZO does not publish.
- **A private practice's name is its name.** A specialist's practice, a home nursing provider or a
  laboratory is registered and contracted under the name its holder chose, often their own: the
  page cannot name the practice another way without misnaming it, and an insured person referred
  to it looks for that name. The holder's name is shown only inside the practice's name, as HZZO
  publishes it, never as a person's page (no first and family name fields, no profession of a
  person); the page's key is the practice's code, not a personal identifier.

## 3. Balancing test: do the doctors' interests override it?

| Factor                  | Assessment                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nature of the data      | Professional data in a professional capacity: a doctor's name, activity and the address of their practice, a place of business open to the public. No special category (art. 9), no data about patients.                                                                                                                                                                                                |
| Reasonable expectations | A contracted doctor is published by HZZO, by name, with the practice's address, every month, for insured persons to choose. A neutral directory repeating it is within what a doctor can expect. A practice's holder chose to trade under their own name, which HZZO publishes with its activities and address: the same holds.                                                                         |
| Source                  | A public authority's own publication, kept current: the pages follow every import, so an outdated contract does not linger.                                                                                                                                                                                                                                                                             |
| Impact                  | Low. No ranking, no ratings, no reviews, no paid placement, no comparison by number of insured persons; neutral order. A practice is placed at its settlement, not at the building. Search engines index the pages, as they index HZZO's files.                                                                                                                                                         |
| Safeguards              | Objection at any time without giving a reason, through the removal form on every page (art. 21): the page is hidden at once, deleted after a light check, and the doctor's code, or the practice's code under its list's scheme, is kept in `directory.suppressions` so no import brings it back. Rectification at the source (HZZO, through the health centre or practice) or through the report form. |
| Vulnerable people       | None identified: the data subjects are professionals.                                                                                                                                                                                                                                                                                                                                                   |
| Children                | Not concerned (a paediatrician's page names the doctor, never a patient).                                                                                                                                                                                                                                                                                                                               |

Weighing these, the interests of insured persons and the public in finding a contracted doctor by
name and place prevail over the doctors' interests, which the safeguards protect, provided the
conditions below hold.

## Conditions (reviewed with every change to the Croatian import)

1. Only names, activity, practice and address are shown; the insured-person counts, status and
   ownership are never stored (`packages/etl/test/hr-integration.test.ts` checks it). A private
   practice's holder is named only inside the practice's name (#250).
2. No ranking, rating, review or paid placement on any Croatian page.
3. The article 14 information is public: the privacy page (`/hr/zastita-osobnih-podataka`), the
   data page (`/hr/podaci`) and a notice with the objection link on every doctor's page.
4. Objections are honoured at once and permanently (suppressions).
5. The import reads only HZZO's current lists.

## Article 14 information

Given publicly, not individually: HZZO publishes no contact details of the doctors, and collecting
them to write to each doctor would mean processing more personal data than the directory needs
(article 14(5)(b), disproportionate effort, with the public measures above). The founder may also
inform the Croatian Medical Chamber (Hrvatska liječnička komora) and the Croatian Dental Chamber
(Hrvatska komora dentalne medicine) when the pages open (to decide).

## Open points for the lawyer

- Confirm article 14(5)(b) with public notice for about 4,700 doctors and the holders of the
  private practices of the lists of institutions, and whether informing the chambers (and the
  Croatian Nursing Council, Hrvatska komora medicinskih sestara) is expected.
- Confirm that the Zakon o provedbi Opće uredbe o zaštiti podataka (NN 42/18) adds no condition
  for reusing a public authority's information about professionals.
- Confirm that HZZO's Otvorena dozvola covers the doctors' names in these lists (the licence
  excludes only content taken from another source), and that the source statement printed on
  every page (the sentence, the list's date, the page's URL and the changes made) meets its
  conditions.
- Confirm that a directory page naming a doctor is not advertising of health services under the
  Zakon o zdravstvenoj zaštiti and the chambers' codes (ADR 0002, "Croatia").
- Confirm the article of the Zakon o elektroničkoj trgovini the legal notice cites (article 6,
  general information).
