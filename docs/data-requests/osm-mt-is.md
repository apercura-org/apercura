# Malta and Iceland: clinical facility map candidates

**Status: source qualified; not imported, not an official licence register.** The December 2026
real search audit found public health centres absent from both directories. The government/provider
pages confirmed the facilities exist, but did not establish a reusable national register. No
request, reminder or correspondence was sent.

## Provenance and legal basis

OpenStreetMap data are made available by the OpenStreetMap Foundation under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Credit: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The public [Geofabrik Malta download](https://download.geofabrik.de/europe/malta.html) and
[Geofabrik Iceland download](https://download.geofabrik.de/europe/iceland.html) explicitly
exclude contributor account and changeset metadata. Only the public PBFs were retrieved.
Both files have replication timestamp **2026-12-05T21:22:02Z**.

| Market | Exact public source                                                                           | SHA-256                                                            |
| ------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| MT     | [malta-261205.osm.pbf](https://download.geofabrik.de/europe/malta/malta-261205.osm.pbf)       | `6fc97cdc871194a9c4bd72f39ef6f25dd5defc34a8e624294a4c48a22323de50` |
| IS     | [iceland-261205.osm.pbf](https://download.geofabrik.de/europe/iceland/iceland-261205.osm.pbf) | `bff0cbc4ab75b323345fbab9d86f303022b66359d051a4946607b4cf9eaac917` |

The map licence allows reuse and requires attribution and share-alike for derived databases.
A production import would be separate from the official pharmacy and medical-centre sources;
it must provide a public ODbL export of that source's derived records, as Germany does.

## Measured inventory

The reproducible local qualification script uses pinned Pyosmium and the exact file hash.
The raw PBF and review output are not committed; the output destination must be a new file
outside the checkout. It keeps only named clinical nodes/complete ways, skips pharmacies,
closed or conflicting entries, and counts relations separately. The way bounding-box centre
is explicitly distinguished from the mapped node and is not a verified public entrance.
No notes, descriptions, email addresses or contributor metadata are exported.

| Measure                                                  |  MT |  IS |
| -------------------------------------------------------- | --: | --: |
| Named clinical node/way candidates, excluding pharmacies |  68 |  97 |
| With street                                              |  33 |  52 |
| With postcode                                            |  18 |  53 |
| With phone                                               |  19 |  39 |
| Unnamed clinical objects left out                        |  10 |  14 |
| Named clinical relations requiring geometry review       |   1 |   3 |
| Exact case-folded same-name pairs within 150 m           |   0 |   0 |

The sample includes the Maltese public health centre missed by the audit; the map calls it
a hospital while [Primary HealthCare](https://primaryhealthcare.gov.mt/en/health-centers/floriana-health-center/)
calls it a health centre. The Icelandic sample includes a clinic whose published street, postcode,
phone and website can be compared with its [public provider page](https://island.is/s/hh/mjodd).
Independent provider pages corroborate existence and inform review, not a grant to reproduce
their content. Map tags are not proof of classification, regulated status, completeness
or current opening. The duplicate screen does not establish that different names are different
premises.

## Reproduce the qualification

Download the exact public PBFs outside the checkout. For example, with the Malta file at
`/tmp/malta-261205.osm.pbf`:

```sh
uv run scripts/qualify-osm-facilities.py \
  --market MT \
  --pbf /tmp/malta-261205.osm.pbf \
  --source-url https://download.geofabrik.de/europe/malta/malta-261205.osm.pbf \
  --sha256 6fc97cdc871194a9c4bd72f39ef6f25dd5defc34a8e624294a4c48a22323de50 \
  --output /tmp/mt-osm-review.json
uv run scripts/test_qualify_osm_facilities.py
```

The qualifier prints aggregate statistics only and creates a private local review file. It
does not contact publishers, change the registry, publish a page or modify the database.

## Reviewed Maltese subset (6 December 2026)

Four mapped nodes were checked against the [official health-centre list](https://primaryhealthcare.gov.mt/en/health-centers/)
and the [November 2026 service charter](https://primaryhealthcare.gov.mt/wp-content/uploads/2026/11/November-2026-Quality-Service-Charter.pdf).
The public provider identifies them as primary-care health centres even where OSM calls them
hospitals. Their identity and street are corroborated. Mosta has a different street in
OSM and is left out until the address is resolved. Only OSM data is reused (ODbL 1.0);
no missing postcode or telephone is filled from the provider site.

## Import acceptance criteria

- Verify the meaning of each proposed kind, deduplicate against the official directory and
  across map objects; never represent a mapped place as a licensed individual practitioner.
- Map stable typed OSM IDs, only use public practice data, preserve the exact source credit
  and source links, and provide ODbL share-alike export. Avoid making up missing addresses
  or showing approximate geometry as a verified street address.
- Add separate market taxonomy and localized coverage disclosures. Keep source-specific
  updates and missing-row guards; an unavailable or empty map source must not delete prior
  records or affect an official register's rows.
- Record the source in ADR 0002 and the market data page before publishing; run synthetic
  tests, real baseline and restricted-role dry run, and append a release task only after
  reviewed counts and guard measurements. Never weaken a circuit breaker.

### Reviewed Icelandic subset (6 December 2026)

The [capital-area health service's centre list](https://island.is/en/o/hh/health-centers)
corroborates the names and street addresses of 15 mapped clinical nodes from the qualified
extract. The official [telephone directory](https://island.is/s/hh/simaskra-og-skrifstofa)
provides a separate check for public contact information. The retained values come only
from OSM, under ODbL 1.0; the government pages are corroboration, not a redistribution
licence. The reviewed node IDs and versions identify the immutable source selection,
not a list of physicians. A single public versioned OSM multi-fetch reads the selected
nodes; no contributor metadata is staged. New nodes or changed versions require review.
