# Slovenia: what is imported, what is not, and whom to ask

> Prepared 2026-11-27 for issue #167. Not legal advice: every licence below was read on
> podatki.gov.si (the dataset's licence and conditions) and on the publisher's own pages that day.

Slovenia opened (`/si`) with doctors: the family doctors, children's and school doctors,
gynaecologists and dentists of the health insurer's daily lists of the doctors who can be chosen
as a personal doctor, with whether each still takes new patients
([data import](../data-import.md#slovenia), [ADR 0002](../adr/0002-multi-country.md#slovenia-si)).
No other specialist, no pharmacy and no hospital is listed.

## Imported

| List                                                                                                   | Publisher                                         | Terms                                                                                               | Credit printed                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Poimenski seznami zdravnikov, ki so lahko osebni zdravniki: general practice, gynaecologists, dentists | Zavod za zdravstveno zavarovanje Slovenije (ZZZS) | Priznanje avtorstva (CC BY 4.0); "Ni omejitev (navedba vira)"; free of charge                       | `Vir: Zavod za zdravstveno zavarovanje Slovenije (ZZZS), Poimenski seznami zdravnikov, ki so lahko osebni zdravniki, CC BY 4.0` |
| Register prostorskih enot (regions, municipalities, settlements, postal areas, streets)                | Geodetska uprava Republike Slovenije (GURS)       | CC BY 4.0; GURS's terms: its name, the kind of data, the date of its state                          | `Vir: Geodetska uprava Republike Slovenije, Register prostorskih enot, stanje {date}`                                           |
| The personal doctors' locations (`LokacijeZdrDelavcevOC.xlsx`), since #372                             | Zavod za zdravstveno zavarovanje Slovenije (ZZZS) | No licence stated; re-use requested from ZZZS on 3 December 2026 ([below](#where-the-doctors-work)) | `Vir: Zavod za zdravstveno zavarovanje Slovenije (ZZZS), Lokacije osebnih zdravnikov, stanje {date}`                            |

Read into a row: the ZZZS doctor number, the doctor's name, each practice's provider name, street,
postcode and post office, the ZZZS activity, and whether the doctor still takes new patients
(`DA`/`NE`) with the list's date. Never read: the ZZZS regional unit, the employment share, the
number of registered patients and the capitation figures, the trainee flag and the obligation to
accept newborns. The lists have no e-mail, phone, private address or gender. Read from the
workbook of locations, by the doctor's number: each location's street, settlement, postcode, post
office and phone ([data import](../data-import.md#zzzss-workbook-of-the-doctors-locations)).

## Not imported, and why

| Candidate                                                                              | What it would add                                | Why not now                                                                                                                                                                                    | Whom to ask, for what                                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| The Medical Chamber's register of doctors and dentists (Zdravniška zbornica Slovenije) | Every doctor and dentist, with their specialties | Its legal notice (`zdravniskazbornica.si/pravno-obvestilo`) forbids republication without permission                                                                                           | The Chamber: permission to republish names, specialties and places of work            |
| ZZZS's monthly detailed lists of active doctors (partner.zzzs.si)                      | Doctors of other activities                      | CC BY 4.0 too, but built around patient counts per doctor, which a page does not need                                                                                                          | Nobody for now                                                                        |
| ZZZS's fourth workbook (additional practices for adults without a personal doctor)     | Practices taking adults without a doctor         | Names no doctor                                                                                                                                                                                | Nobody: a decision of the project                                                     |
| Seznam izvajalcev lekarniške dejavnosti na primarni ravni (Ministry of Health)         | 355 pharmacies with names and addresses          | CC BY 4.0, XLSX, updated as needed (last on 1 June 2026); not in this opening: Slovenia's pages and URLs are doctors' (`/si/zdravnik/…`), a facility needs its own page handling               | The Ministry of Health: how often the list is updated (a follow-up, licence verified) |
| An open register of providers (NIJZ, RIZDDZ)                                           | Every provider and practice                      | Not on podatki.gov.si (searched on 27 November 2026); NIJZ's monthly extract on nijz.si has locations but no doctor and no phone, under contradictory terms ([below](#where-the-doctors-work)) | NIJZ: publication of the register of providers as open data                           |
| Municipalities' own lists of practices                                                 | Local practices                                  | Uneven, local, of unclear terms; the ZZZS lists already cover the personal doctors                                                                                                             | Nobody                                                                                |

## The download addresses

The open data catalogue's resource is an HTML page. That page (since moved to
`https://zavarovanec.zzzs.si/izbira-in-zamenjava-osebnega-zdravnika/seznami-zdravnikov/`) links
the four workbooks of the day at addresses that change with every publication: TYPO3 download links
with a `stdatoteke` id and a `cHash`. The site's `robots.txt` has `Disallow: /*cHash`, an SEO rule
against non-speaking URLs. The import fetches only what the catalogue points to: the page once,
then the three workbooks that name doctors, one after the other with a 2-second pause, with the
ETL's identifying user agent, once a week. ZZZS should still be asked for a stable address and
for its acknowledgement of the weekly download.

The lists give the provider's address (the seat named by `Ulica` and `Kraj`), which is not always
where the doctor sees patients (the ambulanta). Since #372 the pages print the location ZZZS's
workbook of locations gives, and the seat only for a doctor the workbook does not know.

## Where the doctors work

> Checked on 2 December 2026 for issue #341, after the coverage audit found doctors of health
> stations (zdravstvene postaje) shown at their health centre's seat. Not legal advice.

Doctors of a health centre (zdravstveni dom) who work at one of its health stations are shown at
the seat, because the lists give only the provider's address. The audit's examples (doctor
numbers): a family doctor of ZP Bovec (Kot 85, 5230 Bovec) shown at ZD Tolmin's seat, Prešernova
ulica 6 a, Tolmin (13144); a dentist of ZP Kobarid shown in Tolmin (17116); a family doctor of ZP
Vinica shown in Črnomelj (10182); doctors of ZP Črna na Koroškem (13402, 9679) and ZP Mežica
(13933) shown in Ravne na Koroškem. Issue #341 links their pages.

**ZZZS's workbook of the personal doctors' locations.** ZZZS publishes
`https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx`, regenerated every day (the copy read
on 2 December 2026 says "Datum in čas priprave: 02.12.2026 07:30:03"). It is the file Sledilnik's
scripts download as their "address book". One sheet, `Podatki`, one row per personal doctor,
activity and location, with these columns: `Šifra ZZZS dejavnosti`, `Šifra in naziv dejavnosti s
storitvijo`, `Šifra in naziv storitve`, `RIZDDZ številka pogodbenega izvajalca`, `Znanstveni
naziv osebnega zdravnika`, `RIZDDZ številka izbranega osebnega zdravnika`, `Strokovni naziv
osebnega zdravnika`, `RIZDDZ številka izvajalca`, `RIZDDZ številka lokacije izvajalca`, `Ulica in
hišna številka lokacije`, `Naselje lokacije`, `Poštna številka in naziv pošte lokacije`,
`Telefonska številka`. It names no doctor, but the doctor's number is the one of the lists
(`Šifra zdravnika`), so each doctor matches strictly. That day it had 2,667 rows for 2,282 doctors
at 1,107 locations, 2,100 rows with a phone. It gives every example above its health station:
13144 at Kot 85, Bovec, with 05 620 33 20; 17116 at Trg svobode 3 a, Kobarid, with 05 620 33 38;
9679, 10182 and 13933 with a second location as well, so a strict import would keep them at the
seat. A first count, from the file alone: about 2,080 doctors have one location, about 200 have
several, about 370 would change town and about 1,650 would get one phone.

The workbook is not a resource of any dataset on podatki.gov.si, and neither the page of the lists
nor ZZZS's data portal (`https://www.zzzs.si/informacije/podatkovni-portal-zzzs/`) links it. No
licence is published with it. ZZZS's site terms
(`https://www.zzzs.si/pravna-obvestila-in-varovanje-zasebnosti/`, "Avtorske pravice") say:
"Vsebine spletnih strani, ki niso informacije javnega značaja skladno z Zakonom o dostopu do
informacij javnega značaja, so predmet varstva avtorskih in drugih sorodnih pravic […]
Uporabnikom so te vsebine na voljo le za njihovo uporabo in jih ni dovoljeno uporabljati v
komercialne ali kakšne druge pridobitne namene. Uporabnik mora pri uporabi navesti vir […]", and
the footer "Vse pravice so pridržane". The restriction leaves out information of a public
character, which the Access to Public Information Act (ZDIJZ) lets anyone re-use on request: the
body decides by a written decision, or, when crediting the source is the only condition, by an
official note (article 22(3) of the 2017 consolidated text); crediting the source is the
mandatory condition of re-use. The Ministry of Public Administration's opinion 090-20/2016/2 of
16 February 2016, on another ZZZS database (the central medicines database), says that ZZZS, a
public-sector body, must allow access and re-use, updates included, to every applicant on equal
terms, and that applicants should file the re-use request with ZZZS
(`https://www.gov.si/assets/ministrstva/MNZJU/MJU/STIPS/Transparentnost/Pravna-mnenja-MJU/Ponovna-uporaba/Ponovna_uporaba_centralna_baza_zdravil.pdf`).
Whether to rely on that route without ZZZS's answer is the owner's decision; the request is
point 5 of the letter below, sent on 3 December 2026.

**Decision (4 December 2026, #372).** The owner decided to import the workbook without waiting for
ZZZS's answer, to take the most data: each doctor at the locations it gives, with the location's
phone. The pages credit it as ZZZS's terms ask, by naming the source (`Vir: Zavod za zdravstveno
zavarovanje Slovenije (ZZZS), Lokacije osebnih zdravnikov, stanje {date}`), without claiming a
licence, and the data page says that no licence is stated and that its re-use was requested from
ZZZS on 3 December 2026. Should ZZZS refuse, or attach a condition the pages cannot meet, the
import stops reading it (the lists alone place every doctor at the seat again). Measured on the
files of 3 December 2026: 2,354 of the lists' 3,124 rows matched, 650 pages at another address (387
in another municipality), 60 at a second location, 1,885 with a phone; practices went from 793 to
1,008, and the indexable listing pages from 280 to 327 ([data import](../data-import.md#zzzss-workbook-of-the-doctors-locations)).

**NIJZ's register of providers.** NIJZ publishes a monthly extract of the register of providers
(RIZDDZ), "Izvajalci po hierarhiji z odprtimi VZD", as XLSX
(`https://nijz.si/sistem-zdravstvenega-varstva/mesecni-izvlecki-iz-evidence-gibanja-zdravstvenih-delavcev-in-mreze-zdravstvenih-zavodov-rizddz-podatki-o-izvajalcih-pravnih-osebah/`;
latest on 2 December 2026: 13 November 2026). It lists each provider's locations with their
address, settlement, municipality and activities (ZD Tolmin's location 1, "Lokacija Bovec", at
Kot 85, Bovec, for example), with the same provider and location numbers as ZZZS's workbook. It
names no doctor and gives no phone, so it cannot tell which of a health centre's doctors works at
which location. Its terms contradict each other: the footer of nijz.si says "Uporaba in objava
podatkov je dovoljena le z navedbo vira", while `https://nijz.si/pogoji-uporabe/` says
"Prepovedano je kakršnokoli kopiranje, distribucija ali druga uporaba vse zgoraj navedenih
podatkov brez predhodne vednosti in dovoljenja NIJZ".

**Sledilnik.** `https://github.com/sledilnik/zdravniki-data`, the data of zdravniki.sledilnik.org,
reads the same ZZZS files and adds per-practice phones, websites and addresses from its users'
corrections. The repository has no licence, so its data are not open: not used.

## How to ask

The requests are plain requests to the publisher: the lists are already under CC BY 4.0, so
nothing needs a re-use licence. Write to the contact the dataset names on podatki.gov.si (read it
on the day), in English, or in Slovenian once a native speaker has translated the letter:

> Subject: Poimenski seznami zdravnikov, ki so lahko osebni zdravniki – stable addresses of the
> files and the doctors' locations
>
> Dear Sir or Madam,
>
> Apercura (apercura.org) is a free, open source directory of health practitioners, without
> advertising or ratings. For Slovenia it publishes, with the credit your licence asks for, the
> family doctors, children's and school doctors, gynaecologists and dentists of the dataset
> "Poimenski seznami zdravnikov, ki so lahko osebni zdravniki" (CC BY 4.0 on podatki.gov.si): the
> doctor's name and number, the provider's name and address, the activity and whether the doctor
> still accepts insured persons, with the date of the list. It publishes no other field.
>
> The dataset's resource is the page of the lists, whose download links change with each
> publication and carry a cHash, which your robots.txt disallows. Our import reads the page and
> the three workbooks that name doctors once a week, one file at a time. We would be grateful if
> you could:
>
> 1. give a stable address for each of the four files, or publish them as resources of the
>    dataset on podatki.gov.si;
> 2. confirm that a weekly download of the files, as described, is acceptable to you;
> 3. confirm that the credit "Vir: Zavod za zdravstveno zavarovanje Slovenije (ZZZS), Poimenski
>    seznami zdravnikov, ki so lahko osebni zdravniki, CC BY 4.0" is the one you wish;
> 4. tell us whether the lists could also give the address of the practice (ambulanta) where it
>    differs from the provider's seat;
> 5. confirm that we may re-use, with the credit you wish, your workbook of the personal doctors'
>    locations (https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx), which links each
>    doctor's number to the provider's location, its address and its phone, so that a doctor
>    who works at a health station is shown there rather than at the health centre's seat; or
>    add this workbook to the dataset "Poimenski seznami zdravnikov, ki so lahko osebni
>    zdravniki" on podatki.gov.si, under the same CC BY 4.0 licence.
>
> Yours faithfully,

Point 5 in Slovenian, a draft for the native speaker who translates the letter:

> 5. potrdite, da lahko z navedbo vira, ki jo želite, ponovno uporabimo vašo datoteko lokacij
>    osebnih zdravnikov (https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx), ki številko
>    vsakega zdravnika poveže z lokacijo izvajalca, njenim naslovom in telefonsko številko, da bi
>    zdravnika, ki dela v zdravstveni postaji, prikazali tam in ne na sedežu zdravstvenega doma;
>    ali pa to datoteko dodate v zbirko »Poimenski seznami zdravnikov, ki so lahko osebni
>    zdravniki« na portalu podatki.gov.si pod isto licenco CC BY 4.0.

To the Medical Chamber (Zdravniška zbornica Slovenije), through the contact its site names, only
if specialists other than gynaecologists are ever wanted: permission to republish, from its
register of doctors and dentists, each one's name, specialty and place of work, with a credit and
the removal of any page on request. To the Ministry of Health: how often the list of pharmacies
is updated, before deciding on pharmacies. To NIJZ: whether the register of providers can be
published as open data, and which of its two statements on re-use applies to the monthly extract
([above](#where-the-doctors-work)).

**Sent on 3 December 2026.** The letter to ZZZS went first to `info@zzzs.si` (read on the dataset's
record on podatki.gov.si), a mailbox that does not exist; it was resent the same day to ZZZS's public-information address
(`gp@zzzs.si`, given in its catalogue of public information), copied to the dataset's contact on
podatki.gov.si, and ZZZS acknowledged it automatically on 4 December. The permission request to
the Medical Chamber was sent the same day to the Chamber's office address (`gp.zzs@zzs-mcs.si`,
footer of its legal notice). Tracking: [README](README.md#tracking).

Record every answer in the Slovenia section of
[ADR 0002](../adr/0002-multi-country.md#slovenia-si) and here.
