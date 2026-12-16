import { connection } from "next/server";
import { dutyNowOf } from "~/server/duty-clock";
import { listDuty } from "~/server/pro-api/duty";
import { answerApi } from "~/server/pro-api/handler";
import { dutyQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/pharmacies-on-duty`: docs/pro-api.md. */
export async function GET(request: Request) {
	await connection();
	return answerApi(request, "duty", (api) =>
		listDuty(api.sql, api.query(dutyQuery), dutyNowOf(request.headers)),
	);
}
