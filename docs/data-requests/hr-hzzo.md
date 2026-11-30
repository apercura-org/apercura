# Croatia: HZZO, re-use of the lists of contracted doctors

> Updated 2026-11-30 for issue #245. Not legal advice. Tracking: [README](README.md). Have a
> native speaker proofread the Croatian text before sending.

**Status: the licence is settled; Croatia opens (`/hr`).** HZZO's _Otvorena dozvola za ponovnu
uporabu informacija Hrvatskog zavoda za zdravstveno osiguranje_ covers "the contents published on
the official website of the Croatian Health Insurance Fund" and every dataset HZZO authors,
including their structure and metadata. It allows reuse free of charge, without limit of time or
place, for commercial and non-commercial purposes, including adapting the data and combining it
with other data. Its conditions: give HZZO's statement of the source as HZZO words it, with the
date of the last change; link the dataset (its URI); mark every change, edit or reworking as such
in the source statement; never imply that HZZO endorses the reuse. Where HZZO gives no statement
of its own, the licence asks for the sentence "Sadrži informacije tijela javne vlasti u skladu s
Otvorenom dozvolom" with a visible link
([licence](https://hzzo.hr/pravo-na-pristup-informacijama/otvorena-dozvola-za-ponovnu-uporabu-informacija-hrvatskog-zavoda),
read on 30 November 2026). The data.gov.hr mirrors still read "Nije navedena": they are stale
copies, not the files Apercura reads. The letter below is no longer needed for the licence; it
stays ready for the requests that remain (see "How to ask").

## Imported

| List                                                                                                                                                                             | Publisher                                       | Terms                   | Credit printed                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Popis doktora ugovorenih u djelatnosti opće obiteljske medicine, zdravstvene zaštite predškolske djece, zdravstvene zaštite žena, dentalne zdravstvene zaštite (four XLSX files) | Hrvatski zavod za zdravstveno osiguranje (HZZO) | HZZO's Otvorena dozvola | `Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom`, the date of the list, the page's URL, and the changes made |
| GeoNames: Croatia's counties, municipalities and towns, Zagreb's city districts, settlements and postcodes                                                                       | GeoNames                                        | CC BY 4.0               | The GeoNames credit                                                                                                                |

Read into a row: the HZZO doctor code, the doctor's family and given names, the code and name of
the health centre (dom zdravlja) or concessionaire the doctor works for, the activity (the list),
and the practice's address (settlement, street, number, municipality or Zagreb city district).
Never read: the regional office (only to tell two homonymous municipalities apart), the practice's
status (health centre, lease, own premises), its ownership, and the number of insured persons. A
row without a given name is a team with no named doctor (about 200 rows) and is left out. The
lists have no e-mail, phone, private address or gender.

The changes the source statement marks: names and addresses are written in Croatian capitalisation
instead of capitals; each practice is placed in its municipality and at its settlement with
GeoNames; a postcode is added where GeoNames gives the settlement only one.

## Not imported yet, and why

| Candidate                                                                                    | What it would add                                   | Why not now                                                                                                                                  | Follow-up |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama | About 750 outpatient specialist practices and units | Lists practices and polyclinics, not doctors: Croatia's pages are doctors' (`/hr/lijecnik/…`); an establishment needs its own pages and keys | #250      |
| Popis ugovorenih zdravstvenih njega u RH; Popis ugovorenih laboratorija PZZ-a u RH           | About 300 home-nursing providers, 120 labs          | Same: establishments, not doctors                                                                                                            | #250      |
| Popis ugovorenih ljekarni u RH; Adresar bolnica                                              | About 1,200 pharmacies, about 60 hospitals          | Published as `.xls` (BIFF), which the import cannot read without a new dependency                                                            | #251      |
| The Croatian Medical Chamber's directory (HLK)                                               | Every doctor, with specialties                      | A search page, not open data                                                                                                                 | None      |

## How to ask

The letter below was written to settle the licence, which HZZO's Otvorena dozvola now does. Before
sending it, rewrite its "Dozvola" paragraph into three requests: (1) tag the HZZO datasets on
data.gov.hr with the Otvorena dozvola and refresh them, (2) keep the four lists at stable addresses
(their file names change every month: `web_opca_102026.xlsx`), (3) publish the pharmacy and hospital
lists as `.xlsx` or CSV as well as `.xls`.

| Item              | Value                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipient         | Hrvatski zavod za zdravstveno osiguranje (HZZO), n/p službenik za informiranje, Margaretska 3, 10000 Zagreb; copy to the DPO                                                            |
| Channel           | Email to `sluzbenik-za-informiranje@hzzo.hr`, copy `zastita.podataka@hzzo.hr`; HZZO also offers a re-use request form on its access-to-information page                                 |
| Legal basis       | Zakon o pravu na pristup informacijama (ZPPI, NN 25/13, 85/15, 69/22), arts. 27 and 29; default open licence, Pravilnik NN 67/2017, art. 4                                              |
| Response deadline | 15 days (ZPPI, art. 29(4)); no formal decision is needed when the standard open licence is granted free of charge (art. 29(5))                                                          |
| Redress           | Appeal to the Povjerenik za informiranje (Information Commissioner, Trg žrtava fašizma 3, Zagreb, `ppi@pristupinfo.hr`) within 15 days (art. 29(7)), then the High Administrative Court |
| Language          | Croatian, with the English version below                                                                                                                                                |

## Before sending

- **Public sector body: yes.** HZZO is a "javna ustanova" with public powers (Zakon o obveznom
  zdravstvenom osiguranju, art. 97; VERIFIED) and a "tijelo javne vlasti" under ZPPI, art. 5(2).
- **What is published.** HZZO publishes XLSX lists of contracted primary care (general practice,
  paediatrics, gynaecology, dental care; October 2026): doctor surname and name, activity, practice
  status, ownership, number of insured persons, **practice address**, codes; no phone (VERIFIED). No
  statute was found that makes these lists a public register; they are published as public
  information.
- **The licence was the issue; it is settled.** The data.gov.hr copies show "Nije navedena"
  (`license_id: null`) and link to old files, but HZZO's own Otvorena dozvola covers everything on
  its website and every dataset it authors, and allows commercial reuse with attribution and marked
  changes (VERIFIED, 30 November 2026). The letter now only asks HZZO to fix the portal metadata,
  keep stable addresses and publish its `.xls` lists in a readable format.
- ZPPI, art. 30(1)(1), excludes information restricted under art. 15 (including personal data);
  these lists are already published by HZZO, so access is not restricted.

## Dopis (hrvatski)

**Predmet: Zahtjev za ponovnu uporabu informacija: popisi ugovorenih liječnika primarne
zdravstvene zaštite (ZPPI, čl. 27. i 29.)**

Hrvatski zavod za zdravstveno osiguranje, n/p službenika za informiranje i službenika za zaštitu
osobnih podataka
Margaretska 3, 10000 Zagreb

Poštovani,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, objavljuje Apercuru, besplatan, neprofitan imenik
zdravstvenih djelatnika otvorenog koda. Svaka stranica sadrži samo činjenične podatke, uz izvor i
datum ažuriranja. Nema ocjena, oglasa ni plaćenog rangiranja. Svaki djelatnik može preuzeti svoju
stranicu kako bi je ispravio ili dopunio, ili prigovoriti njezinoj objavi; prigovor se uvažava
odmah i zapis se više ne uvozi.

**Tražene informacije.** Na temelju članaka 27. i 29. Zakona o pravu na pristup informacijama
tražimo ponovnu uporabu popisa ugovorenih liječnika primarne zdravstvene zaštite (opća/obiteljska
medicina, zdravstvena zaštita predškolske djece, zdravstvena zaštita žena, dentalna zdravstvena
zaštita) koje HZZO objavljuje na svojim mrežnim stranicama, sa sljedećim podacima: prezime i ime
liječnika, djelatnost, naziv zdravstvene ustanove ili ordinacije i adresa ordinacije. Ne tražimo
druge podatke.

**Format i učestalost.** Postojeće XLSX ili CSV datoteke, s ažuriranjem koje HZZO već provodi.

**Dozvola.** Molimo potvrdu da se na te datoteke primjenjuje otvorena dozvola (Pravilnik o
otvorenim dozvolama, NN 67/2017, čl. 4.) ili licenca Creative Commons Imenovanje 4.0 (CC BY 4.0),
te da se ta dozvola navede i za skupove podataka na portalu data.gov.hr, gdje je trenutačno
naznačeno „Nije navedena". Svaka stranica navodila bi „Izvor: HZZO" i datum preuzimanja. Molimo da
se informacije daju bez naknade (čl. 32.).

**Zaštita podataka.** Riječ je o profesionalnim podacima koje HZZO javno objavljuje. Naša se obrada
temelji na legitimnom interesu (članak 6. stavak 1. točka (f) Opće uredbe o zaštiti podataka):
pomoći pacijentima da pronađu ugovornog liječnika. Djelatnike obavještavamo u skladu s člankom 14.
(obavijest na svakoj stranici i u politici privatnosti) i uvažavamo prigovore u skladu s člankom
21.

Odgovor očekujemo u roku od 15 dana (čl. 29. st. 4.). U slučaju odbijanja zahtjeva, molimo da
navedete razloge i pravni lijek.

Kontakt: {{CONTACT_EMAIL}}.

S poštovanjem,

{{PUBLICATION_DIRECTOR}}, u ime {{PUBLISHER_NAME}}

## Letter (English)

**Subject: Request for re-use of information: lists of contracted primary-care doctors (Right of
Access to Information Act, arts. 27 and 29)**

Croatian Health Insurance Fund, for the attention of the information officer and the data
protection officer
Margaretska 3, 10000 Zagreb

Dear Sir or Madam,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura, a free, non-profit and open-source
directory of health practitioners. Each page shows factual information only, with its source and
date. There are no ratings, no advertising and no paid ranking. Every practitioner can claim their
page to correct or complete it, or object to its publication; an objection is honoured at once and
the entry is never imported again.

**Information requested.** Under articles 27 and 29 of the Right of Access to Information Act, we
request to re-use the lists of contracted primary-care doctors (general and family medicine,
paediatrics, women's health, dental care) that HZZO publishes on its website, with these fields:
doctor's surname and name, activity, name of the health centre or practice, and practice address.
We do not ask for any other data.

**Format and frequency.** The existing XLSX or CSV files, at the update frequency HZZO already
follows.

**Licence.** We ask you to confirm that the open licence applies to these files (Ordinance on open
licences, NN 67/2017, art. 4) or the Creative Commons Attribution 4.0 licence (CC BY 4.0), and to
state that licence for the datasets on data.gov.hr, which currently read "Nije navedena" (not
specified). Every page would credit "Source: HZZO" with the download date. We ask that the
information be provided free of charge (art. 32).

**Data protection.** The data are professional data HZZO publishes. Our processing rests on
legitimate interest (Article 6(1)(f) GDPR): helping patients find a contracted doctor. We inform
practitioners under Article 14 (a notice on every page and in our privacy policy), and honour
objections under Article 21.

We look forward to your answer within 15 days (art. 29(4)). If the request is refused, please
state the reasons and the means of redress.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}

## Sources (checked 2026-11-25; licence read again 2026-11-30)

- Zakon o pravu na pristup informacijama: <https://www.zakon.hr/z/126/Zakon-o-pravu-na-pristup-informacijama>
- Zakon o obveznom zdravstvenom osiguranju, art. 97:
  <https://www.zakon.hr/z/192/Zakon-o-obveznom-zdravstvenom-osiguranju>
- Pravilnik o otvorenim dozvolama (NN 67/2017):
  <https://narodne-novine.nn.hr/clanci/sluzbeni/2017_07_67_1577.html>
- HZZO, contracted primary care:
  <https://hzzo.hr/zdravstvena-zastita/zdravstvena-zastita-pokrivena-obveznim-zdravstvenim-osiguranjem/ugovoreni>
- HZZO, right of access to information (information officer, form):
  <https://hzzo.hr/pravo-na-pristup-informacijama>; open licence:
  <https://hzzo.hr/pravo-na-pristup-informacijama/otvorena-dozvola-za-ponovnu-uporabu-informacija-hrvatskog-zavoda>
- data.gov.hr, contracted primary care:
  <https://data.gov.hr/ckan/api/3/action/package_show?id=ugovoreni-sadr-aji-primarne-zdravstvene-za-tite>
- Povjerenik za informiranje, contact: <https://pristupinfo.hr/kontakt/>
