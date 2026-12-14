/**
 * Whether a practitioner's phone may be shown: the one rule every place that prints a number
 * taken from a practitioner's page follows (its page, the listings, the search, the pharmacies on
 * duty, the establishment pages, the exports, the appointment page).
 *
 * The owner of a claimed page may hide its phone (`practitioner_profiles.show_phone`, the page
 * editor's switch). Like the rest of the owner's content, the choice applies once the page is
 * published (`published_at`): before that, or without a profile, the page shows the registry's
 * facts, its phone included. Hidden, no phone of the practitioner is shown: not its places' (the
 * registry's or its own site's), nor Ameli's. The practitioner's page reads the same rule from its
 * payload, whose `profile` is there only once published (`ownerContentOf`).
 *
 * The SQL forms below are text for `sql.unsafe` (postgres.js), as `NOT_DEPARTMENT_CITY`: they take
 * an alias or a column, never a value.
 */

/** An owner's profile, as far as the phone goes. */
export type PhoneChoice = {
	publishedAt: Date | string | null;
	showPhone: boolean;
};

/** True unless the owner of a published page hid its phone. */
export function ownerShowsPhone(profile: PhoneChoice | null | undefined): boolean {
	return !profile || profile.publishedAt === null || profile.showPhone;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

function identifier(name: string): string {
	if (!IDENTIFIER.test(name)) throw new Error(`Not an SQL identifier: ${name}`);
	return name;
}

/**
 * The rule over a `practitioner_profiles` row aliased `alias`, which a LEFT JOIN may leave null
 * (no profile: shown).
 */
export const PROFILE_SHOWS_PHONE = (alias: string): string => {
	const profile = identifier(alias);
	return `(${profile}.published_at IS NULL OR ${profile}.show_phone)`;
};

/**
 * The rule for the practitioner whose id is the column `practitionerId` (`p.id`): no published
 * profile of theirs hides the phone. One lookup by the profiles' primary key.
 */
export const OWNER_SHOWS_PHONE = (practitionerId: string): string =>
	`NOT EXISTS (SELECT 1 FROM directory.practitioner_profiles owner_choice
		WHERE owner_choice.practitioner_id = ${identifier(practitionerId)}
			AND NOT ${PROFILE_SHOWS_PHONE("owner_choice")})`;
