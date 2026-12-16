import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";

/**
 * Digest of the establishments nobody may find in a file: withheld while an objection is checked,
 * or suppressed. An edition keeps the one of the snapshot it was written from. When today's is
 * another, someone objected since, and the files are withdrawn until they are written again. The
 * set itself is compared, not dates: an objection being recorded while the files are written is
 * seen too. An objection that is confirmed stays in the set, so it withdraws nothing twice.
 *
 * Plain SQL without parameters, for the app's queries as for the snapshot's transaction.
 */
export const EXCLUDED_DIGEST = `(
	SELECT md5(coalesce(string_agg(x.national_id, ',' ORDER BY x.national_id), ''))
	FROM (
		SELECT national_id FROM directory.suppressions
		WHERE country = 'FR' AND id_scheme = '${FR_FINESS_SCHEME}'
		UNION
		SELECT national_id FROM directory.practitioners
		WHERE country = 'FR' AND id_scheme = '${FR_FINESS_SCHEME}' AND withheld_at IS NOT NULL
	) x
)`;
