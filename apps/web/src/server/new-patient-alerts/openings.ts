import type { Sql } from "@apercura/db";
import type { TransactionSql } from "postgres";
import { shownPlaces, stillShown } from "~/server/schedule/read";

/**
 * The statements "takes new patients" the public pages show now, by practitioner and place. A
 * general practitioner who takes patients but not as their family doctor is left out: a regular
 * doctor is what is waited for.
 */
const openStatements = (sql: Sql, nowMs: number) => sql`
	SELECT DISTINCT p.id AS practitioner_id, s.id AS site_id
	FROM ${shownPlaces(sql)}
	JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
	WHERE p.country = 'FR' AND n.status = 'open' AND n.as_family_doctor IS DISTINCT FROM false
		AND ${stillShown(sql, nowMs)}
`;

/**
 * Records the statements that say yes and were not known to, with this moment as the one they
 * turned: the job at every run, and an alert being confirmed, so that what already says yes then is
 * never announced to it as new. In order, as two of them may run at once.
 */
export async function noteOpenings(
	sql: Sql,
	nowMs: number,
	tx: Sql | TransactionSql = sql,
): Promise<number> {
	const added = await tx`
		INSERT INTO care.new_patient_openings (practitioner_id, site_id, opened_at)
		SELECT shown.practitioner_id, shown.site_id, ${new Date(nowMs).toISOString()}::timestamptz
		FROM (${openStatements(sql, nowMs)}) shown
		ORDER BY shown.practitioner_id, shown.site_id
		ON CONFLICT DO NOTHING
	`;
	return added.count;
}

/**
 * The job's reading of the statements: one no longer shown as a yes (changed, lapsed, its page or
 * place hidden) goes, and is news again if it comes back; the new ones come in. Nothing listens to
 * the editor: a missed run is caught up by the next one.
 */
export async function refreshOpenings(sql: Sql, nowMs: number): Promise<number> {
	return sql.begin(async (tx) => {
		await tx`
			DELETE FROM care.new_patient_openings o
			WHERE NOT EXISTS (
				SELECT 1 FROM (${openStatements(sql, nowMs)}) shown
				WHERE shown.practitioner_id = o.practitioner_id AND shown.site_id = o.site_id
			)
		`;
		return noteOpenings(sql, nowMs, tx);
	});
}
