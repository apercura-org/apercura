import { licenceRequestSchema } from "~/lib/locum-licence-schema";
import { alertAdminsQuietly } from "~/server/admin-alerts";
import { readForm, requireMfaSession } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { refuseCrossSite } from "~/server/http/same-origin";
import { LOCUM_LIMITS, locumEnabled } from "~/server/locum/config";
import { LocumError } from "~/server/locum/errors";
import { licenceDocumentsEnabled, requestLicence } from "~/server/locum/licences";
import { consumeRateLimit } from "~/server/rate-limit";
import { MAX_DOCUMENT_BYTES } from "~/server/sealed-documents";
import { getStorage } from "~/server/storage";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/**
 * Sends a student's licence for review: what they typed and the document (PDF, JPEG, PNG or WebP,
 * 10 MB at most), in one go, so that no request waits without its document. The bytes are
 * encrypted with the platform key before they reach the object storage; the response never echoes
 * them.
 */
export async function POST(request: Request) {
	const crossSite = refuseCrossSite(request);
	if (crossSite) return crossSite;
	if (!locumEnabled()) return refuse("NOT_FOUND", 404);
	if (!licenceDocumentsEnabled()) return refuse("DISABLED", 404);
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const userId = guard.value.user.id;
	const form = await readForm(request, MAX_DOCUMENT_BYTES);
	const file = form?.get("file");
	if (!form || !(file instanceof File)) return refuse("BAD_DOCUMENT", 400);
	if (file.size > MAX_DOCUMENT_BYTES) return refuse("BAD_DOCUMENT", 413);
	const { file: _file, ...typed } = Object.fromEntries(form);
	const data = licenceRequestSchema.safeParse({ ...typed, rpps: typed.rpps || null });
	if (!data.success) return refuse("INVALID", 400);
	if (!(await consumeRateLimit(db, `locum-licence:${userId}`, LOCUM_LIMITS.licencesPerUser))) {
		return refuse("TOO_MANY_REQUESTS", 429);
	}
	try {
		const { id } = await requestLicence(db, getStorage(), {
			userId,
			data: data.data,
			bytes: new Uint8Array(await file.arrayBuffer()),
			nowMs: Date.now(),
		});
		await alertAdminsQuietly(db, "licences");
		return Response.json({ id }, { status: 201 });
	} catch (error) {
		if (!(error instanceof LocumError)) throw error;
		const conflicts = ["LICENCE_PENDING", "LICENCE_OVER", "PAGE_HELD"];
		return refuse(error.code, conflicts.includes(error.code) ? 409 : 400);
	}
}
