import type { RedistributableSource } from "@apercura/core/open-data";
import { openDataFilePath } from "@apercura/core/open-data";
import type { OpenDataEdition } from "~/server/open-data/read";

/** A JSON-LD document in the vocabulary of open data portals. */
export type DcatDocument = { "@context": Record<string, string>; "@graph": readonly object[] };

/**
 * The files as a DCAT 3 dataset (https://www.w3.org/TR/vocab-dcat-3/), what open data portals
 * harvest: one distribution per file of the latest edition, with its size and checksum.
 */
export function openDataCatalog(input: {
	/** The page that presents the files. */
	url: string;
	origin: string;
	language: string;
	title: string;
	description: string;
	publisher: string;
	edition: OpenDataEdition;
	sources: readonly RedistributableSource[];
}): DcatDocument {
	const { edition, origin, url } = input;
	const text = (value: string) => ({ "@value": value, "@language": input.language });
	const day = (value: string) => ({ "@value": value, "@type": "xsd:date" });
	const licence = input.sources[0]?.licence.url;
	const distributions = edition.files
		.filter((file) => file.name !== "datapackage.json")
		.map((file) => {
			const address = `${origin}${openDataFilePath(edition.edition, file.name)}`;
			return {
				"@id": address,
				"@type": "dcat:Distribution",
				"dct:title": file.name,
				"dcat:accessURL": { "@id": url },
				"dcat:downloadURL": { "@id": address },
				"dcat:mediaType": {
					"@id": `https://www.iana.org/assignments/media-types/${file.mediaType.split(";")[0]}`,
				},
				"dcat:byteSize": { "@value": String(file.bytes), "@type": "xsd:nonNegativeInteger" },
				"dct:license": { "@id": licence },
				"spdx:checksum": {
					"@type": "spdx:Checksum",
					"spdx:algorithm": { "@id": "spdx:checksumAlgorithm_sha256" },
					"spdx:checksumValue": { "@value": file.sha256, "@type": "xsd:hexBinary" },
				},
			};
		});
	return {
		"@context": {
			dcat: "http://www.w3.org/ns/dcat#",
			dct: "http://purl.org/dc/terms/",
			foaf: "http://xmlns.com/foaf/0.1/",
			spdx: "http://spdx.org/rdf/terms#",
			xsd: "http://www.w3.org/2001/XMLSchema#",
		},
		"@graph": [
			{
				"@id": `${url}#dataset`,
				"@type": "dcat:Dataset",
				"dct:title": text(input.title),
				"dct:description": text(input.description),
				"dct:identifier": "apercura-fr-establishments",
				"dct:publisher": {
					"@type": "foaf:Organization",
					"foaf:name": input.publisher,
					"foaf:homepage": { "@id": `${origin}/` },
				},
				"dct:license": { "@id": licence },
				"dct:source": input.sources.map((source) => ({ "@id": source.url })),
				"dct:spatial": {
					"@id": "http://publications.europa.eu/resource/authority/country/FRA",
				},
				"dct:accrualPeriodicity": {
					"@id": "http://publications.europa.eu/resource/authority/frequency/MONTHLY",
				},
				"dct:modified": day(edition.publishedOn),
				"dcat:version": edition.edition,
				"dcat:landingPage": { "@id": url },
				"dcat:distribution": distributions,
			},
		],
	};
}
