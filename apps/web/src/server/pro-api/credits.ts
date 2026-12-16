import "server-only";
import { apiCredit } from "@apercura/core/api";
import { getImportStatus, type ImportStatus } from "../queries/registry";
import type { ApiCreditField } from "./schemas";

/*
 * What each answer says of its sources: who to credit, under which licence, and how old the data
 * is. Only a source of the allow-list has a credit (`apiCredit` throws for any other).
 */

type ImportName = Parameters<typeof getImportStatus>[0];

/** France's files, under the names its import records them. */
const FR_FILES: Readonly<Record<string, string>> = {
	"annuaire-sante": "personneActivite",
	finess: "finess",
	ameli: "ameli",
};

function publishedOn(country: string, source: string, status: ImportStatus | null): string | null {
	if (!status) return null;
	const file = country === "FR" ? FR_FILES[source] : source;
	return status.listDates[source] ?? (file ? (status.files[file] ?? null) : null);
}

/**
 * The credits of `sources`, and the day the country's sources were last checked. A source's own
 * date is its file's, else the edition its publisher gives; null when it dates neither.
 */
export async function creditsOf(
	country: string,
	sources: readonly string[],
): Promise<{ sources: ApiCreditField[]; checked_on: string | null }> {
	const status = await getImportStatus(country.toLowerCase() as ImportName);
	return {
		sources: [...new Set(sources)].map((source) => {
			const credit = apiCredit(country, source);
			return {
				id: credit.id,
				name: credit.name,
				publisher: credit.publisher,
				url: credit.url,
				licence: credit.licence,
				licence_url: credit.licenceUrl,
				attribution: credit.attribution,
				published_on: publishedOn(country, source, status) ?? credit.asOf,
			};
		}),
		checked_on: status?.checkedAt ?? null,
	};
}
