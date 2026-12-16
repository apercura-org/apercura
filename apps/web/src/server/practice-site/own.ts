import "server-only";
import { requireMember, requireMfaSession } from "../auth/route-guard";
import { getDb } from "../db";
import { practiceSitesEnabled } from "./config";
import { type LoadedPracticeSite, ownPracticeSite } from "./read";

/**
 * The caller's own site, for the two routes that give it outside the space's pages (preview and
 * export): the same checks as the router's, a session that proved a second factor, then the
 * practice's owner. `NOT_FOUND` until the site is saved and its page is published.
 */
export async function requireOwnSite(
	request: Request,
	organizationId: string,
): Promise<{ site: LoadedPracticeSite; userId: string } | { response: Response }> {
	const missing = () => ({ response: Response.json({ error: "NOT_FOUND" }, { status: 404 }) });
	if (!practiceSitesEnabled()) return missing();
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return { response: guard.response };
	const userId = guard.value.user.id;
	const member = await requireMember(db, userId, organizationId, { organization: ["update"] });
	if (!member.ok) return { response: member.response };
	const site = await ownPracticeSite(member.value.organizationId);
	return site ? { site, userId } : missing();
}
