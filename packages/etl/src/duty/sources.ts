/** The rotas of pharmacies on duty `etl:duty` refreshes, by id (`--source`). */
import { cyDutySource } from "./cy";
import { esCastellonDutySource } from "./es-castellon";
import { esMadridDutySource } from "./es-madrid";
import { esNavarraDutySource } from "./es-navarra";
import { esZaragozaDutySource } from "./es-zaragoza";
import { itFirenzeDutySource } from "./it-firenze";
import { itFvgDutySource } from "./it-fvg";
import type { DutySource } from "./types";

export const DUTY_SOURCES: readonly DutySource[] = [
	cyDutySource,
	esMadridDutySource,
	esNavarraDutySource,
	esCastellonDutySource,
	esZaragozaDutySource,
	itFvgDutySource,
	itFirenzeDutySource,
];

export const DUTY_SOURCE_IDS = DUTY_SOURCES.map((source) => source.id);

/** Parses `--source` (comma separated; every source when empty); throws on an unknown id. */
export function parseDutySources(value: string | null | undefined): DutySource[] {
	if (!value) return [...DUTY_SOURCES];
	const ids = [
		...new Set(
			value
				.split(",")
				.map((id) => id.trim())
				.filter(Boolean),
		),
	];
	if (ids.length === 0) throw new Error("At least one duty source is required");
	return ids.map((id) => {
		const source = DUTY_SOURCES.find((candidate) => candidate.id === id);
		if (!source) {
			throw new Error(`Unknown duty source "${id}" (one of ${DUTY_SOURCE_IDS.join(", ")})`);
		}
		return source;
	});
}
