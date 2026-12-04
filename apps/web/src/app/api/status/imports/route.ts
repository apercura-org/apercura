/**
 * The public status of the imports (#382): every release task the runner attempted (its state,
 * attempts, last attempt, and why it failed or was blocked, as a class and a measure), and each
 * import source's last run (status, times, failed guards, lists left out). Read-only, safe to
 * publish: what it answers and why is in `~/server/queries/import-status.ts` and
 * docs/data-import.md, "Release tasks".
 *
 * 200 with the status; 503 `{ "status": "unavailable" }` without a database or when the query
 * fails, never saying why. Never stored: it reads the database on every request, two small
 * queries.
 */
import { connection } from "next/server";
import { getSql } from "~/server/db";
import { readImportStatus } from "~/server/queries/import-status";

const HEADERS = { "Cache-Control": "no-store" };

export async function GET(): Promise<Response> {
	await connection();
	if (!process.env.DATABASE_URL) {
		return Response.json({ status: "unavailable" }, { status: 503, headers: HEADERS });
	}
	try {
		const status = await readImportStatus(getSql());
		return Response.json({ status: "ok", ...status }, { headers: HEADERS });
	} catch {
		return Response.json({ status: "unavailable" }, { status: 503, headers: HEADERS });
	}
}
