import { connection } from "next/server";
import { listPractitioners } from "~/server/pro-api/directory";
import { answerApi } from "~/server/pro-api/handler";
import { practitionersQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/practitioners`: docs/pro-api.md. */
export async function GET(request: Request) {
	await connection();
	return answerApi(request, "practitioners", (api) =>
		listPractitioners(api.sql, api.query(practitionersQuery)),
	);
}
