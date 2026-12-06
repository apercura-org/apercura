# Italy: data we could not import yet

Italy's directory (`/it`) is built from the open data of the Ministry of Health (Ministero della
Salute), published on dati.salute.gov.it under the Italian Open Data Licence v2.0
([`docs/data-import.md`](../data-import.md#italy)): the pharmacies open to the public with their
branches and dispensaries, the parapharmacies, and the hospitals and accredited private clinics of
the yearly hospital bed counts, placed in ISTAT's regions, provinces and municipalities (CC BY 4.0)
at their municipality's point; and, since #331, from seven open lists of regions and autonomous
provinces (Piemonte, Bolzano, Trento, Lombardy, Tuscany, Calabria), which add outpatient clinics,
labs, nursing homes, consultori and other places, and the first phones. A page is a place, under
its own name; no health worker is listed. This file lists every other candidate found on 26
November and 2 December 2026, why it is not imported, and whom to ask, so that requests can be
sent. The request for the register of doctors and dentists (the
FNOMCeO's Albo unico) is [`it-fnomceo.md`](it-fnomceo.md).

The search covered the ministry's portal (dati.salute.gov.it), the national catalogue
(dati.gov.it), ISTAT's boundaries and legal notes, and the FNOMCeO's Albo unico.

## Regional download availability (6 December 2026, #390)

- The Piemonte catalogue still advertises both ARPE lists under CC BY 4.0
  ([public structures](https://www.dati.gov.it/view-dataset/dataset?id=70d75dbd-c84f-4704-bb3a-e67e2dbfed67),
  [private non-hospital production units](https://www.dati.gov.it/view-dataset/dataset?id=e3feb658-0fde-4ee2-a15d-234235f6b6bd)),
  but both published SmartDataNet download URLs timed out locally, matching production's
  fetch failures. No replacement distribution of the same two lists was verified.
- The Lombardy CSV answered locally from both `www.dati.lombardia.it` and the publisher's
  alternate host `dati.lombardia.it`: identical 49,034 bytes and SHA-256, 191 hospital sites,
  186 public fixed lines. The importer tries the latter if the standard CSV fails, with
  the same guards. The Socrata query CSV contains equivalent rows but differed in raw size
  by 19.03%; that distribution failed the size guard and is not used.
- A real restricted-role dry run over the imported ministry hospitals and Lombardy
  enrichment (1,044 indexable pages) with the byte-identical alternate distribution
  completed with no pages changed or unpublished. Production's actual availability is
  not yet verified. The full available Italian baseline (all sources except the two
  inaccessible Piemonte lists) of 6 December produced 29,655 indexable pages. A second
  restricted-role dry run using the alternate host's identical CSV changed and unpublished
  no page. Release task `390-it-lombardy` retries those lists without an override.

Prepared request to the contact shown by the Italian open-data catalogue,
`riuso@dati.piemonte.it` (CSI Piemonte; not sent):

> Oggetto: Download non disponibili — strutture sanitarie pubbliche e UP private non ospedaliere
>
> Buongiorno, Apercura (apercura.org) è un elenco gratuito e open source delle strutture
> sanitarie. I download dei dataset ARPE sopra indicati (ID 22166 e 22122, CC BY 4.0)
> non rispondono più. Potreste indicarci i nuovi URL di download o fornire i CSV aggiornati
> con le relative condizioni di riutilizzo? Richiediamo soltanto i dati delle strutture,
> senza dati personali. Grazie.

English: the two ARPE download URLs no longer respond. Please provide current bulk CSVs
or replacement distribution URLs with the re-use conditions, for facilities only.

## Imported

| Dataset                                                                                                                                                                                             | Publisher                                  | Licence                                                      | Attribution                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [Farmacie](https://www.dati.salute.gov.it/it/dataset/farmacie/) (daily CSV, `FRM_FARMA_5_<YYYYMMDD>.csv`)                                                                                           | Ministero della Salute                     | [IODL 2.0](https://www.dati.gov.it/iodl/2.0/)                | `Fonte: Ministero della Salute, Farmacie, IODL 2.0, aggiornato al {date}`                                                                       |
| [Parafarmacie](https://www.dati.salute.gov.it/it/dataset/parafarmacie/) (daily CSV, `FRM_PFARMA_7_<YYYYMMDD>.csv`)                                                                                  | Ministero della Salute                     | IODL 2.0                                                     | `Fonte: Ministero della Salute, Parafarmacie, IODL 2.0, aggiornato al {date}`                                                                   |
| [Posti letto per struttura ospedaliera 2023](https://www.dati.salute.gov.it/it/dataset/posti-letto-struttura-ospedaliera-2023/) (yearly CSV)                                                        | Ministero della Salute                     | IODL 2.0                                                     | `Fonte: Ministero della Salute, Posti letto per struttura ospedaliera, IODL 2.0, aggiornato al {date}`                                          |
| [Strutture sanitarie pubbliche](https://www.dati.gov.it/view-dataset/dataset?id=70d75dbd-c84f-4704-bb3a-e67e2dbfed67) (#331)                                                                        | Regione Piemonte                           | CC BY 4.0                                                    | `Fonte: Regione Piemonte, Strutture sanitarie pubbliche, CC BY 4.0, aggiornato al {date}`                                                       |
| [Unità Produttive sanitarie private - Strutture non ospedaliere](https://www.dati.gov.it/view-dataset/dataset?id=e3feb658-0fde-4ee2-a15d-234235f6b6bd) (#331)                                       | Regione Piemonte                           | CC BY 4.0                                                    | `Fonte: Regione Piemonte, Unità Produttive sanitarie private - Strutture non ospedaliere, CC BY 4.0, aggiornato al {date}`                      |
| [p_bz-Health](https://data.civis.bz.it/it/dataset/case-di-cura-e-riposo) (rest homes, consultori, health districts, pharmacies, hospitals; #331)                                                    | Provincia autonoma di Bolzano              | CC0 1.0                                                      | `Fonte: Provincia autonoma di Bolzano, servizi geografici p_bz-Health, CC0 1.0, aggiornato al {date}`                                           |
| [Strutture sanitarie pubbliche e accreditate](https://dati.trentino.it/dataset/strutture-sanitarie-dell-azienda-sanitaria-e-convenzionate) (#331; file of 12 April 2021)                            | Azienda Provinciale per i Servizi Sanitari | CC BY 4.0                                                    | `Fonte: Azienda Provinciale per i Servizi Sanitari, Strutture sanitarie pubbliche e accreditate, CC BY 4.0, aggiornato al {date}`               |
| [Elenco Strutture di Ricovero (RIC)](https://www.dati.lombardia.it/d/bxt2-8ckt) (phones of the ministry's hospitals; #331)                                                                          | Regione Lombardia                          | CC0 1.0                                                      | `Fonte: Regione Lombardia, Elenco Strutture di Ricovero (RIC), CC0 1.0, aggiornato al {date}`                                                   |
| [Farmacie](https://dati.toscana.it/dataset/farmacie) (phones of the ministry's pharmacies; #331)                                                                                                    | Regione Toscana                            | CC BY 4.0                                                    | `Fonte: Regione Toscana, Farmacie, CC BY 4.0, aggiornato al {date}`                                                                             |
| [Registro delle strutture sanitarie private accreditate](https://dati.regione.calabria.it/opendata/dataset/registro-delle-strutture-sanitarie-private-accreditate) (#331; file of 22 December 2022) | Regione Calabria                           | CC BY 4.0                                                    | `Fonte: Regione Calabria, Registro delle strutture sanitarie private accreditate, CC BY 4.0, aggiornato al {date}`                              |
| [Confini delle unità amministrative a fini statistici al 1° gennaio 2026](https://www.istat.it/notizia/confini-delle-unita-amministrative-a-fini-statistici-al-1-gennaio-2018-2/) (generalized)     | Istat                                      | CC BY 4.0 ([legal notes](https://www.istat.it/note-legali/)) | `Fonte: Istat, Confini delle unità amministrative a fini statistici al 1° gennaio 2026, CC BY 4.0 (centroidi dei comuni calcolati da Apercura)` |

The date is that of the file the last Italian import read (its `Last-Modified`), else the day of
that import. Columns of the shop lists that are never read into a row: the owner's VAT number
(`p_iva`, `partita_iva`), which for a sole trader identifies the person, and the local health
unit's pharmacy code (`cod_farmacia_asl`). The published company name, which often names the
pharmacists, is not stored: a page keeps the place's own name. The lists' coordinates are read
but, by default, not stored (below).

## Not imported, and why

| Candidate                                                                                                                                                                                                           | What it would add                                             | Why not now                                                                                                                                                                                                                        | Whom to ask, for what                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [FNOMCeO, Albo unico nazionale](https://albounico.fnomceo.it/)                                                                                                                                                      | Named doctors and dentists, their specialties and Ordine      | Commercial reuse forbidden by its terms; per-person data                                                                                                                                                                           | FNOMCeO: [`it-fnomceo.md`](it-fnomceo.md)                                                                                                                                                       |
| Regional open lists of family doctors and paediatricians (MMG, PLS), e.g. [Milan's and Campania's on dati.gov.it](https://www.dati.gov.it/opendata/api/3/action/package_show?id=sanita-medici-di-medicina-generale) | Named GPs and paediatricians with their practice address      | Personal data; licences vary from region to region (CC BY 4.0, CC BY-SA 3.0 IT) and some lists are stale; not imported by choice                                                                                                   | Nobody for now: a decision of the project, after a legitimate-interest assessment per list                                                                                                      |
| Coordinates of the pharmacies and parapharmacies without OpenStreetMap                                                                                                                                              | A map pin and exact distances for about 26,000 places         | The ministry says "Alcune coordinate geografiche pubblicate sono state reperite tramite © OpenStreetMap contributors" without saying which; OpenStreetMap is ODbL, share-alike. Places are at their municipality's point meanwhile | The ministry, the expert named on each dataset's page: which coordinates come from OpenStreetMap (a column per line), or a statement that the published coordinates are reusable under IODL 2.0 |
| Phone numbers of the pharmacies outside Tuscany                                                                                                                                                                     | A number to call                                              | Not in the ministry's lists; Tuscany's open list gives about 540 of them (#331); the other regions' pharmacy registers and Federfarma's "farmacie di turno" are not open data                                                      | The regions' pharmaceutical services; Federfarma, for a licence                                                                                                                                 |
| Lombardy's nursing homes (RSA, `jyyh-hybn`, 741), consultori (`vtbi-rpb9`, `arpv-5ij2`, 237) and pharmacy points (`f77v-rpny`)                                                                                      | Lombardy's nursing homes and consultori, with points          | The licence field is empty on dati.lombardia.it (Socrata `license` null, DCAT `license: None`), though dati.gov.it shows CC BY 4.0 for some: no licence stated is never open                                                       | Regione Lombardia (DG Welfare, ARIA): restore the licence field of these datasets                                                                                                               |
| The regions' other outpatient lists (Tuscany 2015, Sicily 2018, Puglia 2015–16, Lazio 2014–17, Basilicata 2014)                                                                                                     | Outpatient clinics and homes of these regions                 | Open, but years old: a page would show places that may have closed                                                                                                                                                                 | Each region: a current edition of its STS.11 list under an open licence                                                                                                                         |
| "Strutture di ricovero pubbliche e equiparate" and "Case di cura accreditate" (2022, on dati.salute.gov.it)                                                                                                         | Staff counts per hospital and accredited clinic               | Older than the bed counts (2023) and not needed for a page; not read for this opening                                                                                                                                              | Nobody: the same portal and licence                                                                                                                                                             |
| ["Consultori familiari"](https://www.dati.salute.gov.it/it/dataset/consultori-familiari/) (2019)                                                                                                                    | Family counselling centres, with phone and website            | Data of 2019; the consultori of Piemonte, Bolzano and Trento come from their regional lists since #331                                                                                                                             | The expert named on the dataset's page: whether a newer edition is planned                                                                                                                      |
| ["Strutture e attività ASL"](https://www.dati.salute.gov.it/it/dataset/strutture-e-attivita-asl/)                                                                                                                   | The facilities and activities of the local health units (ASL) | Counts per local health unit rather than places with an address; not read in detail                                                                                                                                                | Nobody: the same portal and licence                                                                                                                                                             |
| The outpatient facilities of the national health service (model STS.11: clinics, laboratories, outpatient centres)                                                                                                  | Every outpatient facility of the SSN with its address         | Not found as a national list on dati.salute.gov.it or dati.gov.it; only Piemonte and Trento publish theirs openly (#331)                                                                                                           | The ministry's Direzione generale della digitalizzazione, del sistema informativo sanitario e della statistica: whether the STS.11 facility list can be published under IODL 2.0                |

## How to ask

The Ministry of Health is a public administration: its data may be requested for reuse under
D.Lgs. 36/2006, as amended by D.Lgs. 200/2021, which transposes the Open Data Directive (EU)
2019/1024, and accessed under D.Lgs. 33/2013, article 5(2) (generalised civic access). Both give
30 days to answer (UNVERIFIED on the day for this request: the deadlines were read for
[`it-fnomceo.md`](it-fnomceo.md); read the consolidated texts on normattiva.it before sending).

The portal names no general open-data address: its notes say that each dataset page gives the
e-mail address of the ministry official to write to for requests and questions about the data
("Contatta gli esperti", read on 26 November 2026), and technical problems with downloads go to its
help desk. Write to the expert of each dataset concerned (Farmacie and Parafarmacie for the
coordinates).

Suggested request, about the coordinates' provenance (adapt for the STS.11 facilities):

> Oggetto: Dataset "Farmacie" e "Parafarmacie": provenienza e riutilizzo delle coordinate
> geografiche
>
> Gentili Signore e Signori,
>
> Apercura (apercura.org) è un elenco gratuito e open source di strutture sanitarie. In Italia
> pubblica le farmacie, le parafarmacie e le strutture ospedaliere dei dataset del Ministero della
> Salute (licenza IODL 2.0), citando la fonte e la data di aggiornamento, senza recensioni né
> pubblicità, e su ogni pagina offre la possibilità di chiederne la rimozione.
>
> Le pagine dei dataset "Farmacie" e "Parafarmacie" indicano che "alcune coordinate geografiche
> pubblicate sono state reperite tramite © OpenStreetMap contributors". Poiché i dati di
> OpenStreetMap sono distribuiti con licenza ODbL, che impone di condividerli allo stesso modo, oggi
> collochiamo ogni struttura nel centro del suo comune. Vi chiediamo di indicarci quali coordinate
> provengono da OpenStreetMap (per esempio con un campo per ogni riga), oppure di confermarci che le
> coordinate pubblicate possono essere riutilizzate alle sole condizioni della IODL 2.0.
>
> Restiamo a disposizione per ogni chiarimento.
>
> Distinti saluti

Record every answer in the Italy section of [ADR 0002](../adr/0002-multi-country.md#italy-it) and
here.
