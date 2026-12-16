import type { EstablishmentField } from "./establishments";
import { LICENCE_OUVERTE_2, type RedistributableSource } from "./sources";

/** A file of an edition, as published. */
export interface OpenDataFile {
	readonly name: OpenDataFileName;
	readonly mediaType: string;
	readonly bytes: number;
	/** SHA-256 of the file, in hexadecimal. */
	readonly sha256: string;
}

/** The files of an edition, the description last: it holds the checksums of the two others. */
export const OPEN_DATA_FILES = {
	"establishments.csv": "text/csv; charset=utf-8",
	"establishments.geojson": "application/geo+json",
	"datapackage.json": "application/json",
} as const;
export type OpenDataFileName = keyof typeof OPEN_DATA_FILES;
export const OPEN_DATA_FILE_NAMES = Object.keys(OPEN_DATA_FILES) as OpenDataFileName[];

/** Public path of a file. */
export const openDataFilePath = (edition: string, file: OpenDataFileName): string =>
	`/exports/open-data/fr/${edition}/${file}`;

/**
 * The description of an edition: a Data Package (https://specs.frictionlessdata.io/data-package/)
 * with the fields, the licence, the credits with the date of each source, and the checksums.
 */
export function openDataPackage(input: {
	edition: string;
	createdAt: Date;
	/** The page that presents the files, and tells how to object. */
	homepage: string;
	rows: number;
	fields: readonly EstablishmentField[];
	files: readonly OpenDataFile[];
	sources: readonly (RedistributableSource & { date: string | null })[];
}) {
	const resource = (name: OpenDataFileName, extra: Record<string, unknown>) =>
		input.files
			.filter((file) => file.name === name)
			.map((file) => ({
				name: name.replace(".", "-"),
				path: name,
				mediatype: file.mediaType.split(";")[0],
				encoding: "utf-8",
				bytes: file.bytes,
				hash: `sha256:${file.sha256}`,
				...extra,
			}));
	return {
		name: "apercura-fr-establishments",
		title: "Health establishments of France that patients visit or contact",
		description:
			"Establishments of the FINESS register of the kinds a patient visits or contacts, placed in their current commune. This edition replaces every previous one: delete those you hold. An establishment whose page was removed after an objection is absent from it. An edition is written again when somebody objects: take it again at least once a month. In the CSV file, a text that starts with a character a spreadsheet reads as a formula is preceded by an apostrophe.",
		homepage: input.homepage,
		version: input.edition,
		created: input.createdAt.toISOString(),
		licenses: [
			{
				name: LICENCE_OUVERTE_2.id,
				title: LICENCE_OUVERTE_2.title,
				path: LICENCE_OUVERTE_2.url,
			},
		],
		sources: input.sources.map((source) => ({
			title: source.credit,
			path: source.url,
			licence: source.licence.id,
			...(source.date ? { date: source.date } : {}),
		})),
		rows: input.rows,
		resources: [
			...resource("establishments.csv", {
				profile: "tabular-data-resource",
				format: "csv",
				dialect: { delimiter: ",", lineTerminator: "\r\n", header: true },
				schema: {
					fields: input.fields.map(({ name, type, description }) => ({
						name,
						type: type === "uri" ? "string" : type,
						...(type === "uri" ? { format: "uri" } : {}),
						description,
					})),
					primaryKey: "finess",
					missingValues: [""],
				},
			}),
			...resource("establishments.geojson", { format: "geojson" }),
		],
	};
}
