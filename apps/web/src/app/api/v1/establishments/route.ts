import { connection } from "next/server";
import { listEstablishments } from "~/server/pro-api/directory";
import { answerApi } from "~/server/pro-api/handler";
import { establishmentsQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/establishments`: docs/pro-api.md. */
export async function GET(request: Request) {
	await connection();
	return answerApi(request, "establishments", (api) =>
		listEstablishments(api.sql, api.query(establishmentsQuery)),
	);
}
