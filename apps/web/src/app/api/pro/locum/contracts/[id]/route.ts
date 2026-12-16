import { connection } from "next/server";
import { z } from "zod";
import { requireMember, requireMfaSession } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { contractsEnabled } from "~/server/locum/config";
import { type ContractParty, contractFile } from "~/server/locum/contracts";
import { LocumError } from "~/server/locum/errors";

const notFound = () => Response.json({ error: "NOT_FOUND" }, { status: 404 });

/**
 * A contract's PDF for either side of the engagement, behind the checks of the tRPC procedures:
 * the feature, a session with a second factor, then the side. `?organizationId=` names the
 * practice of a member who may read its replacements; without it, the caller is the locum.
 * `?document=unsigned` gives the document as it was proposed, which the printed hash is about.
 */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/locum/contracts/[id]">,
) {
	// Per-request: never prerendered at build time.
	await connection();
	if (!contractsEnabled()) return notFound();
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const userId = guard.value.user.id;
	const query = new URL(request.url).searchParams;
	const organizationId = query.get("organizationId");
	let party: ContractParty = { side: "locum", userId };
	if (organizationId) {
		const member = await requireMember(db, userId, organizationId, { locum: ["read"] });
		if (!member.ok) return member.response;
		party = { side: "practice", organizationId: member.value.organizationId, userId };
	}
	const { id } = await params;
	if (!z.uuid().safeParse(id).success) return notFound();
	const unsigned = query.get("document") === "unsigned";
	const file = await contractFile(db, { party, contractId: id, unsigned }).catch(
		(error: unknown) => {
			if (error instanceof LocumError) return null;
			throw error;
		},
	);
	if (!file) return notFound();
	return new Response(file.bytes as BodyInit, {
		headers: {
			"content-type": "application/pdf",
			// Opens in the browser's reader: it is read before it is signed.
			"content-disposition": `inline; filename="${file.name}"`,
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
		},
	});
}
