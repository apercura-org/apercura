import type { CountryCode } from "../country";

/*
 * Which sources of the directory may leave it again as files. An allow-list, closed by default: a
 * source that is not named here, or named as refused, gives no field to any file. An entry needs a
 * licence read in our own documents (`reference`); an assumption is not one.
 */

/** A licence the files may carry. */
export const LICENCE_OUVERTE_2 = {
	/** SPDX identifier. */
	id: "etalab-2.0",
	title: "Licence Ouverte 2.0",
	url: "https://www.etalab.gouv.fr/licence-ouverte-open-licence/",
} as const;

export type OpenDataLicence = typeof LICENCE_OUVERTE_2;

type SourceFacts = {
	/** Market whose directory reads the source. */
	readonly country: CountryCode;
	readonly id: string;
	/** Where the licence, or the reason of the refusal, was read in this repository. */
	readonly reference: string;
};

export type RedistributableSource = SourceFacts & {
	readonly redistributable: true;
	readonly name: string;
	readonly publisher: string;
	readonly url: string;
	readonly licence: OpenDataLicence;
	/** The credit the licence asks for; the date of the data is printed beside it. */
	readonly credit: string;
	/** Whether what is built from the source must carry the source's own licence. */
	readonly shareAlike: boolean;
	/** The source's file in an import run (`directory.etl_runs.files`), which dates it. */
	readonly runFile: string | null;
};

export type RefusedSource = SourceFacts & {
	readonly redistributable: false;
	readonly reason: string;
};

export type OpenDataSource = RedistributableSource | RefusedSource;

export const OPEN_DATA_SOURCES: readonly OpenDataSource[] = [
	{
		country: "FR",
		id: "finess",
		redistributable: true,
		name: "FINESS+",
		// Producer named by the data set's page on data.gouv.fr, read on 2026-12-16.
		publisher: "Agence du Numérique en Santé",
		url: "https://www.data.gouv.fr/datasets/finess-structures-1",
		licence: LICENCE_OUVERTE_2,
		credit: "Répertoire FINESS, Agence du Numérique en Santé",
		shareAlike: false,
		runFile: "finess",
		reference: "docs/data-import.md, Sources and FINESS establishments",
	},
	{
		country: "FR",
		id: "ameli-cds",
		redistributable: true,
		name: "Annuaire santé Ameli : centres de santé",
		publisher: "Caisse nationale de l’Assurance Maladie",
		url: "https://www.data.gouv.fr/datasets/annuaire-sante-ameli",
		licence: LICENCE_OUVERTE_2,
		credit: "Annuaire santé Ameli, Caisse nationale de l’Assurance Maladie",
		shareAlike: false,
		runFile: "ameliCds",
		reference: "docs/data-import.md, FINESS establishments (Ameli's list of health centres)",
	},
	{
		country: "FR",
		id: "geo-api",
		redistributable: true,
		name: "API Géo",
		publisher: "Insee, IGN",
		url: "https://geo.api.gouv.fr",
		licence: LICENCE_OUVERTE_2,
		credit: "API Géo ; Insee, Code officiel géographique ; IGN",
		shareAlike: false,
		runFile: null,
		reference: "docs/data-import.md, Sources",
	},
	{
		country: "FR",
		id: "annuaire-sante",
		redistributable: false,
		reason:
			"The licence allows it, but the register names people, and the records of processing cover their public pages only, not files handed over for any use.",
		reference: "docs/legal/records-of-processing.md, C-1; docs/legal/dpia-draft.md, 2.2",
	},
	{
		country: "FR",
		id: "ameli",
		redistributable: false,
		reason:
			"The list of practitioners names people, as the register does: their public pages only.",
		reference: "docs/legal/records-of-processing.md, C-1; docs/legal/dpia-draft.md, 2.2",
	},
];

/** The source, when it may be given back; null when refused or simply not settled. */
export function redistributableSource(
	country: string,
	id: string,
	sources: readonly OpenDataSource[] = OPEN_DATA_SOURCES,
): RedistributableSource | null {
	const found = sources.find((source) => source.country === country && source.id === id);
	return found?.redistributable ? found : null;
}

/** The sources a market's files credit: those the given fields come from. */
export const creditedSources = (
	country: string,
	fields: readonly { readonly source: string | null }[],
	sources: readonly OpenDataSource[] = OPEN_DATA_SOURCES,
): RedistributableSource[] =>
	sources.flatMap((source) =>
		source.redistributable &&
		source.country === country &&
		fields.some((field) => field.source === source.id)
			? [source]
			: [],
	);
