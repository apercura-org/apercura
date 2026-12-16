/*
 * How a free time is named to the model: `20261218T083000Z`. Digits and no colon, so that the
 * guard never takes the instant, in UTC, for a clock time the model may say.
 */

export function timeId(instant: Date): string {
	return instant.toISOString().replace(/\.\d+/, "").replace(/[-:]/g, "");
}

/** The instant a model named, or null when it wrote something else. */
export function instantOfTimeId(id: string): Date | null {
	const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(id);
	if (!match) return null;
	const [, year, month, day, hour, minute, second] = match;
	const instant = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
	return Number.isNaN(instant.getTime()) ? null : instant;
}
