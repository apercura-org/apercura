# Open data files

Every month, Apercura gives part of the directory back as files anyone may download and reuse:
France's health establishments, geocoded, deduplicated and placed in their current commune. The page
is `/fr/donnees-ouvertes` (`/fr-en/open-data` in English).

- **Off by default**: `FEATURE_OPEN_DATA=true` turns it on ([configuration](./configuration.md)), for
  the app and the scheduler. It needs the object storage (`S3_*`). Off, no file is written, the page
  and the downloads answer 404 and the sitemap leaves the page out. The files already written stay in
  the storage, out of reach.
- **France only**, under the Licence Ouverte 2.0.

## What is published, and what is not

One row per establishment that has a page of its own ([FINESS establishments](./data-import.md#finess-establishments-323)):
its FINESS number, name, kind, category, address, commune, department, region, coordinates, the care a
health centre offers according to Ameli, the address of its page and the date of the register's file.
The fields and their order are `ESTABLISHMENT_FIELDS` in
[`packages/core/src/open-data/establishments.ts`](../packages/core/src/open-data/establishments.ts).

Left out, always:

- an establishment whose page is withheld while an objection is checked, one that was removed for
  good (`directory.suppressions`), one that closed, one out of the listings, and one whose place its
  owner hides;
- what an owner states on a page (texts, languages, web site, telephone number, opening hours);
- telephone numbers and e-mail addresses;
- internal identifiers and claims.

### No practitioner, for now

There is no file of practitioners. The licence of the Annuaire Santé would allow it; our own
documents do not settle it. The [records of processing](./legal/records-of-processing.md) (C-1) and
the balancing test of the [DPIA](./legal/dpia-draft.md) (2.2) cover a public page per person: they
weigh neutral pages that are taken down when the person objects. A file handed to anybody for any use
is another purpose with other recipients, and a copy already downloaded cannot be taken back. The
privacy notice tells practitioners nothing of it either. Before such a file is written, these must
exist: a balancing test for that purpose, the notice completed, and a decision on how an objection
reaches those who reuse the file. Then the sources `annuaire-sante` and `ameli` can be allowed.

An establishment may bear a person's name (a pharmacy often does). The privacy notice already says so,
and gives that person the same right to object: see [An objection](#an-objection).

While the files are on, the notice also says that these names are in files for reuse
(`LegalModules.privacy.openData`). **Before they are turned on**, the publisher must confirm that text
with the other legal ones, and write the balancing test of the
[records of processing](./legal/records-of-processing.md) (C-1b).

## The allow-list of sources

[`packages/core/src/open-data/sources.ts`](../packages/core/src/open-data/sources.ts) says, per market
and source, whether its data may be given back, under which licence, with which credit, and where that
was read. It is **closed by default**: a source that is not in it, or is there as refused, gives no
field. Each field names its source, so a source removed from the list takes its fields out of the next
edition.

| Source                         | Given back | Licence             | Read in                                                           |
| ------------------------------ | ---------- | ------------------- | ----------------------------------------------------------------- |
| FINESS+                        | yes        | Licence Ouverte 2.0 | [data import](./data-import.md#sources)                           |
| Ameli's list of health centres | yes        | Licence Ouverte 2.0 | [data import](./data-import.md#finess-establishments-323)         |
| API Géo (communes)             | yes        | Licence Ouverte 2.0 | [data import](./data-import.md#sources)                           |
| Annuaire Santé (RPPS)          | no         | Licence Ouverte 2.0 | it names people, see above                                        |
| Ameli's list of practitioners  | no         | Licence Ouverte 2.0 | it names people, see above                                        |
| Anything else                  | no         |                     | not settled; the geocoder's points are therefore left out as well |

FINESS is credited to the Agence du Numérique en Santé, the producer the
[data set's page](https://www.data.gouv.fr/datasets/finess-structures-1) names (read on 2026-12-16).

Another market needs its own entries, fields and query. A source under a non-commercial or
no-redistribution licence never enters the list, and one under a share-alike licence (OpenStreetMap)
keeps its own licence in a file of its own, as the `/exports/*-openstreetmap.csv` files do.

## An edition

An edition is named after its month in France (`2026-12`) and holds three files:

| File                     | What it is                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `establishments.csv`     | UTF-8, commas, CRLF, a header                                                                                                     |
| `establishments.geojson` | The same rows as points (RFC 7946), one feature per line                                                                          |
| `datapackage.json`       | A [Data Package](https://specs.frictionlessdata.io/data-package/): fields, licence, credits with their dates, sizes and checksums |

A cell of the CSV file that starts with `=`, `+`, `-`, `@`, `|` or `%` is preceded by an apostrophe:
a spreadsheet would run it as a formula. Numbers are written as they are.

**How it is made.** `jobs:tick open-data`, part of every `jobs:tick`, writes the month's edition as soon
as it is missing and the directory has been imported at least once. It reads the database with a
cursor, 1,000 rows at a time, in one read-only snapshot, so both files hold the same rows, and sends
them to the storage in parts of 8 MiB: no file is ever held whole in memory. The edition's row in
`directory.open_data_editions` turns `published` last, and the page and the downloads go through that
row.

**When it fails.** A storage out of order, a killed process or an empty result leaves the previous
edition the latest one. What was sent is deleted, the error is reported, and the edition is tried again
six hours later.

**Only the latest edition is kept**: a new one, once published, has the one before deleted, files and
row. Each edition says that it replaces the previous ones, which must be deleted.

### An objection

The files are withdrawn as soon as an establishment's page is withheld or removed for good, as the page
itself is. Each edition keeps a digest of the establishments that were in that case when its files were
written (`apps/web/src/server/open-data/excluded.ts`); the page and every download compare it with
today's, and an edition whose digest differs is not offered: its files answer 404. The next run of
`jobs:tick` deletes them and writes the month's edition again, without the establishment. An objection
recorded while the files are being written is seen the same way. An objection that is rejected has the
edition written again too; the establishment is back in the files with the first edition written after
an import has listed it again.

Two things stay for the next edition: a place its owner hides, and an establishment that closes. And a
copy somebody downloaded cannot be taken back: the page asks those who reuse the files to take them
again at least once a month.

## Downloads

`/exports/open-data/fr/{edition}/{file}` streams a file of a published edition through the app, since
the storage may have no public address. It answers `Range` requests (a stopped download resumes),
`If-Range`, `If-None-Match` and `HEAD`, and names the licence in a `Link` header. A cache has to ask
again each time (`no-cache`), because of objections. The files are sent as they are, never compressed on
the way, so that sizes, checksums and ranges are the file's own.

The page carries the same facts for open data portals as a
[DCAT 3](https://www.w3.org/TR/vocab-dcat-3/) dataset in JSON-LD (`apps/web/src/lib/dcat.ts`).
