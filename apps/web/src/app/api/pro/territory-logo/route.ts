import { z } from "zod";
import { readForm, requireMfaSession } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { refuseCrossSite } from "~/server/http/same-origin";
import { MAX_PHOTO_BYTES, PhotoError } from "~/server/profile/photo";
import { consumeRateLimit } from "~/server/rate-limit";
import { getStorage } from "~/server/storage";
import { TERRITORY_SETTINGS, territoriesEnabled } from "~/server/territories/config";
import { setDraftLogo } from "~/server/territories/logo";
import { editsTerritory } from "~/server/territories/service";

/**
 * The logo of a territory's page, into its draft: JPEG, PNG or WebP of 5 MB at most, re-encoded
 * without metadata under a random key. Same checks as the procedures: second factor, then editor
 * of this territory.
 */
export async function POST(request: Request) {
	const crossSite = refuseCrossSite(request);
	if (crossSite) return crossSite;
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	if (!territoriesEnabled()) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
	const form = await readForm(request, MAX_PHOTO_BYTES);
	const territoryId = z.uuid().safeParse(form?.get("territoryId"));
	const file = form?.get("file");
	if (!territoryId.success || !(file instanceof File)) {
		return Response.json({ error: "UNSUPPORTED" }, { status: 400 });
	}
	if (!(await editsTerritory(db, territoryId.data, guard.value.user.id))) {
		return Response.json({ error: "FORBIDDEN" }, { status: 403 });
	}
	if (file.size > MAX_PHOTO_BYTES) return Response.json({ error: "TOO_LARGE" }, { status: 413 });
	const key = `territory-logo:${territoryId.data}`;
	if (!(await consumeRateLimit(db, key, TERRITORY_SETTINGS.logos))) {
		return Response.json({ error: "TOO_MANY_REQUESTS" }, { status: 429 });
	}
	try {
		const bytes = new Uint8Array(await file.arrayBuffer());
		const logo = await setDraftLogo(db, getStorage(), territoryId.data, bytes);
		return Response.json(logo, { status: 201 });
	} catch (error) {
		if (error instanceof PhotoError) {
			return Response.json(
				{ error: error.code },
				{ status: error.code === "TOO_LARGE" ? 413 : 415 },
			);
		}
		throw error;
	}
}
