# Switzerland: Stiftung Refdata, consent to republish GLN partner data

> Sent 2026-12-03 to `info@refdata.ch`, which refused it (550 5.4.1 Access denied); resent the same
> day to the addresses below. Checked 2026-11-25. Not legal advice. Tracking: [README](README.md).

| Item              | Value                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| Recipient         | Stiftung Refdata, Baarerstrasse 2, 6300 Zug                                                     |
| Channel           | Email to `partner@refdata.ch`, copy `admin@refdata.ch` (refdata.ch/de/kontakt, 2026-12-03)      |
| Legal basis       | **None.** Refdata is a private non-profit foundation; this is a request for its written consent |
| Response deadline | None                                                                                            |
| Redress           | None                                                                                            |
| Language          | German, with the English version below                                                          |

## Answer and implementation status (2026-12-06)

Refdata Services granted written permission on 4 December 2026. The agreement is stored in
`apercura-org/apercura-data/ch-refdata/agreement.md`. The published downloads may be reused
without fees or a query limit, in any application, provided Refdata is credited and the
published reference values are not altered. Supplementary information may be added; Refdata
accepts no liability. The directory will credit Refdata in German, French and Italian with
the retrieval date. Preserve the original GLN, name, profession and active status; a derived
listing kind or commune must not overwrite a reference value. Only active Swiss health
professionals and the fields requested below are in scope; no helpers, organisations,
private street addresses or additional personal data.

The FOPH standard MedReg interface was declined for a publisher without a Swiss seat, so this
consented source is the route to practitioner pages.

Since 2 April 2026 the [publisher's XML download instructions](https://www.refdata.ch/de/partner-refdatabase-zugang-ueber-xml-und-soap)
require registration and an API subscription key at [developer.refdata.ch](https://developer.refdata.ch/).
The [API guide](https://www.refdata.ch/images/UserGuideApiPortalRefdata-1v0.pdf) names the
Refdata Public Files product, which delivers daily ZIP-compressed XML and requires a subscription
key. No key or IHP XML/ZIP is in the private data repository as of 6 December. Do not guess the
new bulk XML schema from the previous SOAP interface or scrape the person-by-person search.
Obtain the IHP file through the documented product, archive it privately with retrieval date
and provenance, and keep the subscription key only in the hosting secret store. The import
and its synthetic fixture can then be based on the actual file layout, and a real dry run as
`apercura_etl` must precede a first-import release task (#388).

The official [2026 reference-data guide](https://www.refdata.ch/images/PDF_DE/Guide_Partner-refdatabase_DE.pdf)
clarifies a crucial coverage limitation: only about 31% of active individual
entries have a published workplace location; a private address yields no
published town. It also distinguishes health professionals from administrative
helpers and says that specialist titles, street addresses, phone numbers and
emails are not published. A GLN alone is therefore not evidence of a public
place of care or a medical specialty. Do not infer missing places or publish a
private address.

The [developer API guide](https://www.refdata.ch/images/UserGuideApiPortalRefdata-1v0.pdf)
specifies the official ZIP endpoint and the `X-API-Key` header. An opt-in
`etl:source-preflight --source refdata` command now prepares retrieval without
publishing any records; see [runtime credentials](../configuration.md#authorized-publisher-extracts).
The actual new XML format must still be verified on an authorized download.

## Original request, before sending

- **Status.** A private non-profit foundation, operated by its subsidiary Refdata Services GmbH
  (Partner-refdatabase guide, version 2/2026; VERIFIED). Not a public body.
- **What is published.** The Partner-refdatabase is free online and as an XML download, described
  as "lizenzfrei", and third parties may take over and enrich the base data (guide, § 5.1); but the
  published fields are only GLN, name, given name, profession, status and a short work address
  (town and canton): **no street, no phone, no specialty** (§ 5.5). Use for advertising is excluded
  (§ 6.2) (VERIFIED). The Refdata disclaimer requires "vorheriger schriftlicher Zustimmung" for
  republication (ADR 0002, CH9): hence this letter.
- **Value.** GLN data help verify claims and link MedReg entries; they cannot build a directory on
  their own (no street address). Low priority next to [ch-medreg.md](ch-medreg.md).

## Brief (Deutsch)

**Betreff: Bitte um schriftliche Zustimmung zur Weiterveröffentlichung von Daten der
Partner-refdatabase (GLN)**

Stiftung Refdata
Baarerstrasse 2, 6300 Zug

Sehr geehrte Damen und Herren

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, veröffentlicht Apercura, ein kostenloses, nicht
gewinnorientiertes Open-Source-Verzeichnis von Gesundheitsfachpersonen. Jede Seite enthält nur
sachliche Angaben mit Quelle und Aktualisierungsdatum. Es gibt keine Bewertungen, keine Werbung und
keine bezahlte Platzierung. Jede Fachperson kann ihre Seite übernehmen, um sie zu berichtigen oder
zu ergänzen, oder der Veröffentlichung widersprechen; ein Widerspruch wird sofort umgesetzt, und
der Eintrag wird nie wieder importiert.

**Anliegen.** Wir bitten um Ihre schriftliche Zustimmung, folgende Daten der Partner-refdatabase
für aktive Gesundheitsfachpersonen auf den Seiten unseres Verzeichnisses weiterzuveröffentlichen:
GLN, Name und Vorname, Beruf, Status sowie Ort und Kanton der Tätigkeit. Weitere Daten benötigen
wir nicht. Die Daten werden nicht zu Werbezwecken verwendet.

**Format und Häufigkeit.** Der bestehende XML-Download, monatlich.

**Lizenz.** Wir bitten um die Lizenz Creative Commons Namensnennung 4.0 (CC BY 4.0) oder
gleichwertige Bedingungen. Jede Seite würde „Quelle: Refdata" mit dem Abrufdatum angeben.

**Datenschutz.** Es handelt sich um berufliche Daten, die Refdata öffentlich zugänglich macht.
Unsere Bearbeitung stützt sich auf das berechtigte Interesse (Art. 6 Abs. 1 Bst. f DSGVO); wir
informieren die Fachpersonen (Art. 14 DSGVO und Art. 19 revDSG, durch einen Hinweis auf jeder Seite
und in unserer Datenschutzerklärung) und beachten ihren Widerspruch (Art. 21 DSGVO und Art. 30 Abs.
2 Bst. b revDSG).

Für Ihre Antwort danken wir Ihnen im Voraus.

Kontakt: {{CONTACT_EMAIL}}.

Freundliche Grüsse

{{PUBLICATION_DIRECTOR}}, für {{PUBLISHER_NAME}}

## Letter (English)

**Subject: Request for written consent to republish data of the Partner-refdatabase (GLN)**

Stiftung Refdata
Baarerstrasse 2, 6300 Zug

Dear Sir or Madam,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura, a free, non-profit and open-source
directory of health practitioners. Each page shows factual information only, with its source and
date. There are no ratings, no advertising and no paid ranking. Every practitioner can claim their
page to correct or complete it, or object to its publication; an objection is honoured at once and
the entry is never imported again.

**Request.** We ask for your written consent to republish the following data of the
Partner-refdatabase, for active health professionals, on the pages of our directory: GLN, name and
given name, profession, status, and town and canton of practice. We need no other data. The data
will not be used for advertising.

**Format and frequency.** The existing XML download, monthly.

**Licence.** We ask for the Creative Commons Attribution 4.0 licence (CC BY 4.0) or equivalent
terms. Every page would credit "Source: Refdata" with the retrieval date.

**Data protection.** The data are professional data Refdata makes publicly available. Our
processing rests on legitimate interest (Article 6(1)(f) GDPR); we inform practitioners (Article 14
GDPR and article 19 nFADP, through a notice on every page and in our privacy policy) and honour
their objections (Article 21 GDPR and article 30(2)(b) nFADP).

Thank you in advance for your answer.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}

## Sources (checked 2026-11-25)

- Refdata, Partner-refdatabase guide (2/2026):
  <https://www.refdata.ch/images/PDF_DE/Guide_Partner-refdatabase_DE.pdf>
- Refdata, disclaimer: <https://www.refdata.ch/de/disclaimer>
- Data Protection Act (SR 235.1): <https://www.fedlex.admin.ch/eli/cc/2022/491/de>
