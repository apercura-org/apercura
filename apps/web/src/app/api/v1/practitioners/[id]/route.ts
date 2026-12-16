import { connection } from "next/server";
import { readPractitioner } from "~/server/pro-api/directory";
import { answerApi } from "~/server/pro-api/handler";
import { practitionerQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/practitioners/{id}`: an RPPS (or its register's number), or a page's slug. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
	await connection();
	const { id } = await params;
	return answerApi(request, "practitioners", (api) =>
		readPractitioner(api.sql, api.query(practitionerQuery).country, id),
	);
}
