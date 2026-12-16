import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "~/lib/locale";
import { requireMfaSession, requirePlatformAdmin } from "~/server/auth/route-guard";
import { getDb } from "~/server/db";
import { figuresCsv } from "~/server/stats/figures-csv";
import { platformFigures } from "~/server/stats/platform-figures";

/** The weekly figures of the platform as CSV, in the language of `?locale=`, for an administrator. */
export async function GET(request: Request) {
	// Per-request: never prerendered at build time.
	await connection();
	const db = getDb();
	const guard = await requireMfaSession(db, request.headers);
	if (!guard.ok) return guard.response;
	const admin = await requirePlatformAdmin(db, guard.value.user.id);
	if (!admin.ok) return admin.response;
	const locale = resolveLocale(new URL(request.url).searchParams.get("locale") ?? "");
	const t = await getTranslations({ locale, namespace: "Admin.figures" });
	const figures = await platformFigures(db, Date.now());
	return new Response(figuresCsv(figures, t), {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": `attachment; filename="apercura-${figures.weeks[0]?.id}.csv"`,
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
		},
	});
}
