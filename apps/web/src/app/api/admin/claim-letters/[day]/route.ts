import { connection } from "next/server";
import { z } from "zod";
import { serverEnv } from "~/env";
import { requireMfaSession, requirePlatformAdmin } from "~/server/auth/route-guard";
import { claimLettersEnabled } from "~/server/claims/letters/config";
import { lettersPdf } from "~/server/claims/letters/letter-pdf";
import { tellLetters } from "~/server/claims/letters/notices";
import { printLetters } from "~/server/claims/letters/queue";
import { proUrl } from "~/server/claims/notify";
import { getDb } from "~/server/db";

/**
 * The letters of one day (`2026-11-05`, in Paris) with their codes, as one PDF to print, for a
 * platform administrator (FEATURE_CLAIM_BY_POST). Each letter read is in the audit log; nothing is
 * cached. Downloading it again gives the same letters.
 */
export async function GET(
	request: Request,
	context: RouteContext<"/api/admin/claim-letters/[day]">,
) {
	// Per-request: never prerendered at build time.
	await connection();
	if (!claimLettersEnabled()) return new Response(null, { status: 404 });
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const admin = await requirePlatformAdmin(db, guard.value.user.id);
	if (!admin.ok) return admin.response;
	const { day } = await context.params;
	if (!z.iso.date().safeParse(day).success) return new Response(null, { status: 404 });
	const { letters, moved } = await printLetters(db, {
		day,
		adminId: guard.value.user.id,
		nowMs: Date.now(),
		headers: request.headers,
	});
	await tellLetters(db, moved, "claimLetterCancelled");
	if (letters.length === 0) return new Response(null, { status: 404 });
	const bytes = await lettersPdf(letters, {
		day,
		sender: {
			name: serverEnv.LEGAL_PUBLISHER_NAME ?? "Apercura",
			address: serverEnv.LEGAL_PUBLISHER_ADDRESS ?? null,
			email: serverEnv.LEGAL_CONTACT_EMAIL ?? null,
			page: proUrl("/pro/courrier", "fr").replace(/^https?:\/\//, ""),
		},
	});
	return new Response(bytes, {
		headers: {
			"content-type": "application/pdf",
			"content-disposition": `attachment; filename="courriers-${day}.pdf"`,
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
		},
	});
}
