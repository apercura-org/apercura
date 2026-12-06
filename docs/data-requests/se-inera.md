# Sweden: Inera, national public care-unit data (HSA / 1177)

> Prepared 2026-12-06 for #391; not sent. Tracking: [README](README.md).

## Findings

1177's [Hitta vård](https://www.inera.se/tjanster/alla-tjanster-a-o/1177-informationsportal/hitta-vard/)
contact cards cover the country. Most fields come from Inera's HSA catalogue; regions and
municipalities are responsible for the cards' contents. Public display on 1177 is not itself
permission to republish or harvest the directory.

Inera's [HSA service-specific terms](https://www.inera.se/globalassets/inera/media/dokument/kontakta-oss/avtal/btv/katalogtjanst-hsa---beskrivning-och-tjanstespecifika-villkor.pdf)
(version 1.4, 10 December 2025), sections 5.1.2 and 5.1.5, identify a useful route: a consumer
connection limited to public units (`Förenklad anslutning publik enhetsinformation`). It requires
a signed agreement and a trust declaration; HSA FileService and the service contracts are
contractual interfaces, not an anonymous open-data API. No unrestricted national distribution or
re-use licence was found. Ask for an existing non-personal public export under the Swedish
open-data law (2022:818), or written permission and terms for the public-unit connection. Do not
request employee or patient information, authenticated HSA records, or access to 1177 accounts.

Inera says that it applies public-record access rules and publishes
[registrator@inera.se](https://www.inera.se/kontakta-oss/fragor-om-inera/) for public-record
requests. Technical questions may go through its [public services form](https://www.inera.se/kontakta-oss/fragor-om-ineras-tjanster/).
If Inera cannot authorise re-use on behalf of the regions, ask it to identify the competent
rights holder. This is a request, not an assertion that the act compels a new export.

The private data repository contains no Stockholm workbook as of 6 December 2026; only the
Kronoberg PDF is present. The latter has no practice addresses and includes staff contact details;
do not import it. Keep the regional requests open while pursuing the national source.

A further source check on 6 December found [Vårdbetyg's open comparison dataset](https://github.com/arpi09/vardbetyg-open-data).
Its compilation has a CC BY 4.0 statement, but the underlying data retains its
respective terms. The national survey-derived unit list gives names, municipalities
and some HSA IDs, not visiting addresses or facility coordinates. It is useful as
a coverage cross-check, not a substitute for a licensed current directory with
public workplace addresses. Do not infer a point or import ratings.
The private workbook preflight is ready (`etl:source-preflight --source stockholm`);
it does not claim the workbook is received or importable until its provenance and
schema are verified.

## Swedish

**Ämne: Begäran om vidareutnyttjande av publika vårdenhetsuppgifter från HSA / Hitta vård**

Till Inera AB,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, driver Apercura (apercura.org), en kostnadsfri
katalog med öppen källkod över vårdinrättningar i Europa. Katalogen har inga annonser,
betyg eller recensioner. I Sverige vill vi hjälpa invånare att hitta vårdcentraler och
andra vårdmottagningar, med tydlig källhänvisning och uppdateringsdatum.

Vi önskar ta del av och vidareutnyttja en befintlig nationell export av de vårdenheter som
är markerade som publika i HSA och visas i Hitta vård på 1177.se, helst i CSV, Excel eller
JSON. Vi önskar endast enhetens HSA-id, namn, typ av mottagning, vårdgivare, besöksadress,
postnummer, ort, kommun, region, koordinater (om de finns), offentlig telefon och webbadress
samt datum för uppdatering. Vi behöver inga uppgifter om patienter eller enskilda
medarbetare, personnummer, behörigheter eller interna kontaktuppgifter.

Vi ber om information om eventuella öppna distributioner och villkoren för
vidareutnyttjande enligt lagen (2022:818) om den offentliga sektorns tillgängliggörande
av data. Om en öppen export inte finns, kan Apercura få skriftligt tillstånd att
återpublicera dessa publika enhetsuppgifter genom förenklad anslutning till HSA?
Vilka avtalsvillkor, anslutningskrav, avgifter och källhänvisningar gäller i så fall?
Om regionerna själva beslutar om vidareutnyttjande, ber vi er hänvisa oss till rätt
kontakt.

Vi avser att uppdatera uppgifterna regelbundet och att ange källa på varje sida.
Vi tar gärna emot ett befintligt utdrag; vi begär inte att ni skapar en ny databas.

Kontakt: {{CONTACT_EMAIL}}.

Med vänlig hälsning,

{{PUBLICATION_DIRECTOR}}, för {{PUBLISHER_NAME}}

## English version for reference

**Subject: Request to re-use public care-unit data from HSA / Hitta vård**

Dear Inera,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura (apercura.org), a free,
open-source directory of health facilities in Europe, with no advertising, ratings or
reviews. In Sweden we want to help residents find primary-care centres and other
clinics, with the source and update date clearly identified.

We request access to and re-use of an existing national export of the public care units
in HSA shown by Hitta vård on 1177.se, preferably in CSV, Excel or JSON. We request only
the unit's HSA ID, name, type, provider, visiting address, postcode, town, municipality,
region, coordinates if available, public telephone and website, and update date. We do
not need patient or individual employee records, personal identification numbers,
authorisation data or internal contact details.

Could you identify any open distribution and the conditions for re-use under Act
(2022:818) on the availability of public-sector data? If there is no open export,
could we obtain written permission to republish these public unit records through the
simplified HSA consumer connection? Please describe the contract, eligibility, fees and
attribution requirements. If the regions retain the authority to grant re-use, please
direct us to the responsible contact.

We would refresh the data regularly and credit its source on every page. Any existing
extract is welcome; we do not request that you create a new database.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}
