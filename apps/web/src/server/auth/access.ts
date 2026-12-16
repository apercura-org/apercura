/**
 * Organization roles and what each one may do (Better Auth access control).
 *
 * - owner: everything, including the team, opening the agenda and the audit log.
 * - practitioner: their agenda and their public page.
 * - assistant: the agenda only; no page edits, no security settings.
 *
 * Replacements (`locum`): an assistant prepares missions and reads the applications; only the
 * owner and the practitioners commit the practice (`engage`: accept or cancel an engagement).
 *
 * Paid services (`billing`): the owner alone, who pays for them.
 *
 * A temporary membership (a locum during a replacement) has no role of its own: it is an assistant
 * held to one practitioner's agenda (`membershipCan`).
 *
 * Platform administrators are not an organization role: see `user.isPlatformAdmin`.
 * Pure module, safe to import from tests and client code.
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

export const statements = {
	...defaultStatements,
	agenda: ["read", "write", "open"],
	page: ["read", "update"],
	security: ["read", "update"],
	audit: ["read"],
	locum: ["read", "write", "engage"],
	billing: ["manage"],
	/** The phone assistant: its calls and messages, then its settings. */
	calls: ["read", "write", "manage"],
} as const;

export const ac = createAccessControl(statements);

export const owner = ac.newRole({
	organization: ["update", "delete"],
	member: ["create", "update", "delete"],
	invitation: ["create", "cancel"],
	agenda: ["read", "write", "open"],
	page: ["read", "update"],
	security: ["read", "update"],
	audit: ["read"],
	locum: ["read", "write", "engage"],
	billing: ["manage"],
	calls: ["read", "write", "manage"],
});

export const practitioner = ac.newRole({
	agenda: ["read", "write"],
	page: ["read", "update"],
	locum: ["read", "write", "engage"],
	calls: ["read", "write"],
});

export const assistant = ac.newRole({
	agenda: ["read", "write"],
	locum: ["read", "write"],
	calls: ["read", "write"],
});

export const roles = { owner, practitioner, assistant };

export type OrganizationRole = keyof typeof roles;

export const ORGANIZATION_ROLES = Object.keys(roles) as OrganizationRole[];

type Statements = typeof statements;

/** A permission request, e.g. `{ agenda: ["write"] }`. */
export type Permissions = { [Resource in keyof Statements]?: Statements[Resource][number][] };

/**
 * Whether a stored member role grants every requested permission. Better Auth
 * stores several roles comma-separated; unknown roles grant nothing.
 */
export function roleCan(storedRole: string, permissions: Permissions): boolean {
	const requested = Object.entries(permissions).filter(([, actions]) => actions?.length);
	if (requested.length === 0) {
		return false;
	}
	return storedRole
		.split(",")
		.map((name) => name.trim())
		.some((name) => {
			if (!Object.hasOwn(roles, name)) {
				return false;
			}
			return roles[name as OrganizationRole].authorize(permissions as never).success;
		});
}

/** What a temporary membership may reach: one practitioner's agenda, between two instants. */
export interface AgendaScope {
	practitionerId: number;
	from: Date;
	/** Not included. */
	until: Date;
}

/** The role behind a temporary membership: the narrowest that runs the day's agenda. */
export const TEMPORARY_ROLE: OrganizationRole = "assistant";

/**
 * Whether a membership grants every requested permission. A temporary one grants the agenda's and
 * nothing else of its role: no replacements, no page, no team, whatever the roles become. Who
 * asks for `agenda` must hold the request to `membership.scope`.
 */
export function membershipCan(
	membership: { role: string; scope: AgendaScope | null },
	permissions: Permissions,
): boolean {
	return (
		roleCan(membership.role, permissions) &&
		(membership.scope === null ||
			Object.keys(permissions).every((resource) => resource === "agenda"))
	);
}
