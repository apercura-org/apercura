# Germany: data we could not import yet

Germany's directory (`/de`) is built from the directory of hospitals and of prevention and
rehabilitation clinics that the statistical offices of the Bund and the Länder publish every year
(Statistisches Bundesamt, "Verzeichnis der Krankenhäuser und Vorsorge- oder
Rehabilitationseinrichtungen"), from the pharmacy lists of Thuringia, Brandenburg and Berlin, and
from the care homes' and hospices' lists of North Rhine-Westphalia, Berlin, Brandenburg, Hamburg and
Thuringia (#327), placed in the Länder, Kreise and Gemeinden of Destatis's municipalities' directory
(GV-ISys)
([`docs/data-import.md`](../data-import.md#germany)). A page is a facility, under its name in the
source. This file lists every other candidate found on 26 November 2026, why it is not imported,
and whom to ask, so that requests can be sent. The requests for the registers of doctors are
[`de-kbv.md`](de-kbv.md) and [`de-aerztekammern.md`](de-aerztekammern.md).

The search covered Destatis and the statistical portal (statistikportal.de), GovData, the Länder's
geoportals and the GDI-DE catalogue, the BKG's open data, the G-BA's quality reports and the
Bundes-Klinik-Atlas.

## Imported

| Dataset                                                                                                                                                                                                     | Publisher                                                       | Licence                                                                            | Attribution                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [Verzeichnis der Krankenhäuser und Vorsorge- oder Rehabilitationseinrichtungen](https://www.statistikportal.de/de/veroeffentlichungen/krankenhausverzeichnis) 2024                                          | Statistisches Bundesamt (Destatis), for the statistical offices | "Vervielfältigung und Verbreitung, auch auszugsweise, mit Quellenangabe gestattet" | `© Statistisches Bundesamt (Destatis), 2026`                                                                                       |
| [GV-ISys: alle politisch selbständigen Gemeinden](https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/_inhalt.html), 31.12.2025                                               | Statistisches Bundesamt (Destatis)                              | The same note                                                                      | `© Statistisches Bundesamt (Destatis), 2026`                                                                                       |
| [Apotheken in Thüringen](https://registry.gdi-de.org/id/de.th.csw/259ef2fc-1c82-40cc-99c6-f5b9b1d3dbeb)                                                                                                     | Thüringer Landesamt für Verbraucherschutz, through the GDI-Th   | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de)                   | `© GDI-Th`                                                                                                                         |
| [Standorte der Apotheken im Land Brandenburg](https://registry.gdi-de.org/id/de.bb.metadata/62474539-faa4-4d28-a7ab-74375cf826b4)                                                                           | LAVG Brandenburg, through the LGB                               | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)                                | `© Landesamt für Arbeitsschutz, Verbraucherschutz und Gesundheit Brandenburg, dl-de/by-2-0 (Daten geändert)`, dataset URI          |
| [Apothekenstandorte Berlin](https://gdi.berlin.de/geonetwork/srv/ger/catalog.search#/metadata/b1377689-ce9c-4f1b-8bc4-5b37ed421dab), Stand 03.07.2024                                                       | SenWGP, the LAGeSo's data, through the GDI Berlin               | [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0)                            | none required; credited `Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin / LAGeSo`                                 |
| [Heimfinder NRW](https://open.nrw/dataset/heimfinder_nrw_1616492841), daily                                                                                                                                 | MAGS NRW, mirrored by the Kreis Viersen                         | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)                                | `© Ministerium für Arbeit, Gesundheit und Soziales des Landes Nordrhein-Westfalen (Heimfinder NRW), dl-de/by-2-0 (Daten geändert)` |
| [Ausgewählte Pflege- und pflegeflankierende Angebote in Berlin](https://gdi.berlin.de/geonetwork/srv/ger/catalog.search#/metadata/b0122abe-5bdc-4f1a-bfdf-7f544d99d81a): care homes and stationary hospices | SenWGP (Landespflegestrukturplanung), through the GDI Berlin    | [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0)                            | none required; credited `Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin`                                          |
| [Einrichtungs- und Pflegeschulverzeichnis – Pflegefonds Brandenburg](https://www.govdata.de/suche/daten/einrichtungs-und-pflegeschulverzeichnis-pflegefonds-brandenburg2bd2f), Stand 31.12.2025             | LASV Brandenburg                                                | dl-de/zero-2-0 (`dl-zero-de/2.0` in its DCAT)                                      | none required; credited `Landesamt für Soziales und Versorgung des Landes Brandenburg (LASV)`                                      |
| [Vollstationäre Pflegeeinrichtungen Hamburg](https://geodienste.hamburg.de/HH_WFS_Vollstationaere_Pflegeeinrichtungen?service=WFS&request=GetCapabilities), monthly                                         | BAGSFI Hamburg                                                  | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)                                | `Freie und Hansestadt Hamburg, Behörde für Arbeit, Gesundheit, Soziales, Familie und Integration, dl-de/by-2-0 (Daten geändert)`   |
| [Alten- und Pflegeheime in Thüringen](https://registry.gdi-de.org/id/de.th.csw/e127d42c-3a44-40d7-9739-9efab7ea6f5d), December 2023                                                                         | TMSGAF, through the GDI-Th                                      | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de)                   | `© GDI-Th`                                                                                                                         |
| [Hospizstandorte und Hilfsangebote in Thüringen](https://registry.gdi-de.org/id/de.th.csw/ef22d885-56c7-439e-9787-50e1d70f91cb), 1 April 2026                                                               | Thüringer Hospiz- und Palliativverband, through the GDI-Th      | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de)                   | `© GDI-Th`                                                                                                                         |

Columns of the directory that are read but never stored: e-mail and web addresses, the operator's
name, the beds and the pseudonymous hospital id. Brandenburg's hospital pharmacies are left out.
Of the care lists, the contact persons, e-mail addresses, operators and free places are never read;
the ambulant services and day care, the Thuringian hospice list's palliative wards, SAPV teams and
groups are left out ([`docs/data-import.md`](../data-import.md#care-homes-hospices-and-berlins-pharmacies-327)).

Until the KBV and the chambers answer, the doctors', dentists', psychotherapists' and
physiotherapists' practices come from [OpenStreetMap](https://www.openstreetmap.org/copyright)
(#376: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), `© OpenStreetMap contributors,
ODbL`), read through the Overpass API, not complete, and offered back under the ODbL as a
derivative database (`/exports/de-openstreetmap.csv`,
[`docs/data-import.md`](../data-import.md#practices-from-openstreetmap-376)). A register's licence
would replace them, kind by kind.

## Not imported, and why

| Candidate                                                                                                                                    | What it would add                                                                   | Why not now                                                                                                                                                                                                                                                                                      | Whom to ask                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| [Apotheken Saarland](https://registry.gdi-de.org/id/de.sl/0aa5051b-19fe-48e3-b5b9-588b0d821f4f) (WFS, 295 pharmacies, CC BY 4.0, `© GDI-SL`) | Saarland's pharmacies                                                               | Digitised by the Geodatenzentrum from the Apothekerkammer's website on 8 March 2021 and not updated since: pages would list pharmacies closed since; its ids are the GIS server's row numbers                                                                                                    | Geodatenzentrum Saarland (MUKMAV, Referat E/6) for an update; the Apothekerkammer des Saarlandes         |
| The other Länder's pharmacies (about 16,000)                                                                                                 | Every public pharmacy                                                               | No open list found: the chambers' searches (and aponet.de) are not licensed for reuse; some cities publish theirs (Rostock, Kiel, Erkrath) but a city is not a Land, and several are OpenStreetMap extracts (ODbL)                                                                               | Each Land's supervising authority (the Landesamt or ministry that licenses pharmacies), one request each |
| An update of Berlin's pharmacies                                                                                                             | Berlin's pharmacies as they are today                                               | The open list is the LAGeSo's of 3 July 2024, not updated since: some pharmacies have closed or moved; its pages print its date                                                                                                                                                                  | SenWGP (gbe@senwgp.berlin.de, the record's contact), for a current list under the same licence           |
| The other Länder's care homes and hospices; ambulant care services                                                                           | Every care home                                                                     | No open, current list found: Rhineland-Palatinate's (about 1,430) carries its licence only on GovData, Saxony's Pflegenetz is CC BY-NC-ND, Saarland's homes date from March 2021; the AOK's Pflegenavigator export forbids passing the data on; ambulant services' names are often their owner's | Each Land's ministry for care; the Landesverbände der Pflegekassen for the § 7 SGB XI lists              |
| [Bundes-Klinik-Atlas](https://bundes-klinik-atlas.de) export                                                                                 | Each site's InEK site number (a stable id), coordinates, cases per treatment, staff | Its terms require the G-BA's and IQTIG's permission for reuse; the InEK site directory is not open either                                                                                                                                                                                        | Bundesministerium für Gesundheit and the G-BA, for a reuse licence of the site list                      |
| G-BA quality reports (Qualitätsberichte der Krankenhäuser)                                                                                   | Departments, procedures and staff by site                                           | Reuse is limited to the purposes of the G-BA's rules (Regelungen zum Qualitätsbericht) and needs an application                                                                                                                                                                                  | G-BA, Abteilung Qualitätssicherung                                                                       |
| KBV, 116117 Arztsuche; the chambers' doctor searches                                                                                         | Named doctors, their specialty and practice                                         | Per-person data; no reuse licence (ADR 0002, "Germany")                                                                                                                                                                                                                                          | `de-kbv.md`, `de-aerztekammern.md`                                                                       |
| Postcode areas (PLZ polygons)                                                                                                                | Placing a site by postcode, a postcode search                                       | Deutsche Post's postcode areas are licensed; OpenStreetMap's are ODbL                                                                                                                                                                                                                            | Nobody: GV-ISys gives the postcode of each Gemeinde's seat, which the places keep                        |
| Coordinates of each hospital site                                                                                                            | A map pin and exact distances                                                       | The directory publishes none; geocoding with the BKG's geocoder needs a licence for bulk use; Thuringia's and Brandenburg's pharmacies have theirs                                                                                                                                               | BKG (Dienstleistungszentrum) about the geocoder's terms                                                  |
| Emergency pharmacies (Notdienst) and opening hours                                                                                           | Which pharmacy is open tonight                                                      | Published by the chambers, not licensed for reuse                                                                                                                                                                                                                                                | The Landesapothekerkammern                                                                               |

## How to ask

Data held by a federal or Land body is reused under the Datennutzungsgesetz (DNG, 16 July 2021),
which transposes the Open Data Directive (EU) 2019/1024; its § 1(2) gives no right to have data
made available, only rules on the reuse of what is. Access may be requested under the
Informationsfreiheitsgesetz of the Bund (IFG, § 7: an answer within a month) or the Land's own law
where it has one (Saarland: SIFG; Thuringia: ThürTG; Brandenburg: AIG). UNVERIFIED on the day, like
the terms of the G-BA's quality reports and of the BKG's geocoder above: read the current texts on
gesetze-im-internet.de, the Land's legal portal or the publisher's page before sending.

Suggested request, to a Land's supervising authority for its list of pharmacies:

> Betreff: Bitte um Bereitstellung des Apothekenverzeichnisses als offene Daten
>
> Sehr geehrte Damen und Herren,
>
> Apercura (apercura.org) ist ein kostenloses, quelloffenes Verzeichnis von Gesundheits-
> einrichtungen. In Deutschland veröffentlicht es die Krankenhäuser und Vorsorge- oder
> Rehabilitationseinrichtungen aus dem Verzeichnis der Statistischen Ämter des Bundes und der
> Länder sowie die Apotheken, Pflegeheime und Hospize der Länder, die ihre Verzeichnisse als
> offene Daten bereitstellen (Apotheken: Thüringen, Brandenburg, Berlin; Pflegeheime: Berlin,
> Brandenburg, Hamburg, Nordrhein-Westfalen, Thüringen), mit Quellenangabe, ohne Bewertungen und
> ohne Werbung; jede Seite kann von der Einrichtung berichtigt oder entfernt werden.
>
> Wir bitten Sie, das Verzeichnis der öffentlichen Apotheken Ihres Landes (Name, Anschrift,
> Telefon, Haupt- oder Filialapotheke; ohne personenbezogene Angaben der Inhaberinnen und Inhaber)
> in einem offenen Format (CSV, GeoJSON) und mit regelmäßiger Aktualisierung unter der Datenlizenz
> Deutschland – Namensnennung – 2.0, Zero – 2.0 oder CC BY 4.0 bereitzustellen, wie es Thüringen,
> Brandenburg und Berlin tun.
>
> Für Rückfragen stehen wir gern zur Verfügung.
>
> Mit freundlichen Grüßen

Record every answer in the Germany section of [ADR 0002](../adr/0002-multi-country.md#germany-de)
and here.
