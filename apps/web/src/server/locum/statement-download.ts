import "server-only";
import type { Database } from "@apercura/db";
import { connection } from "next/server";
import { requireMember, requireMfaSession } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { locumEnabled } from "./config";
import { LocumError } from "./errors";
import type { StatementParty } from "./statements";

const notFound = () => Response.json({ error: "NOT_FOUND" }, { status: 404 });

/** What a download answers with, or null when there is nothing to download. */
type File = { name: string; type: string; body: BodyInit } | null;

/**
 * A document of the statements as a download, behind the checks of the tRPC procedures: the
 * feature, a session with a second factor, then the side. `?organizationId=` names the practice of
 * a member who may read its replacements; without it, the caller is the locum.
 */
export async function statementDownload(
	request: Request,
	file: (db: Database, party: StatementParty, query: URLSearchParams) => Promise<File>,
): Promise<Response> {
	// Per-request: never prerendered at build time.
	await connection();
	if (!locumEnabled()) return notFound();
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const query = new URL(request.url).searchParams;
	const organizationId = query.get("organizationId");
	let party: StatementParty = { side: "locum", userId: guard.value.user.id };
	if (organizationId) {
		const member = await requireMember(db, guard.value.user.id, organizationId, {
			locum: ["read"],
		});
		if (!member.ok) return member.response;
		party = { side: "practice", organizationId: member.value.organizationId };
	}
	const found = await file(db, party, query).catch((error: unknown) => {
		if (error instanceof LocumError) return null;
		throw error;
	});
	if (!found) return notFound();
	return new Response(found.body, {
		headers: {
			"content-type": found.type,
			"content-disposition": `attachment; filename="${found.name}"`,
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
		},
	});
}
