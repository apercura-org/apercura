import { connection } from "next/server";
import { z } from "zod";
import { requireMfaSession, requirePlatformAdmin } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { locumEnabled } from "~/server/locum/config";
import { LocumError } from "~/server/locum/errors";
import { readLicenceDocument } from "~/server/locum/licences";
import { documentResponse } from "~/server/sealed-documents";
import { getStorage } from "~/server/storage";

/**
 * Decrypts one student's licence for a platform administrator, on demand. The audit entry is
 * written before any byte is returned; nothing is cached.
 */
export async function GET(
	request: Request,
	context: RouteContext<"/api/admin/licence-documents/[id]">,
) {
	// Per-request: never prerendered at build time.
	await connection();
	if (!locumEnabled()) return new Response(null, { status: 404 });
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const admin = await requirePlatformAdmin(db, guard.value.user.id);
	if (!admin.ok) return admin.response;
	const { id } = await context.params;
	if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
	try {
		return documentResponse(
			await readLicenceDocument(db, getStorage(), {
				id,
				adminId: guard.value.user.id,
				headers: request.headers,
			}),
		);
	} catch (error) {
		if (error instanceof LocumError) return new Response(null, { status: 404 });
		throw error;
	}
}
