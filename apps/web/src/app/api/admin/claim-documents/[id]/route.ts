import { connection } from "next/server";
import { z } from "zod";
import { requireMfaSession, requirePlatformAdmin } from "~/server/auth/route-guard";
import { ClaimError, readClaimDocument } from "~/server/claims/service";
import { getDb } from "~/server/db";
import { documentResponse } from "~/server/sealed-documents";
import { getStorage } from "~/server/storage";

/**
 * Decrypts one claim document for a platform administrator, on demand. The
 * audit entry is written before any byte is returned; nothing is cached.
 */
export async function GET(
	request: Request,
	context: RouteContext<"/api/admin/claim-documents/[id]">,
) {
	// Per-request: never prerendered at build time.
	await connection();
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const admin = await requirePlatformAdmin(db, guard.value.user.id);
	if (!admin.ok) return admin.response;
	const { id } = await context.params;
	if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
	try {
		const document = await readClaimDocument(db, getStorage(), {
			documentId: id,
			adminId: guard.value.user.id,
			headers: request.headers,
		});
		return documentResponse(document);
	} catch (error) {
		if (error instanceof ClaimError) return new Response(null, { status: 404 });
		throw error;
	}
}
