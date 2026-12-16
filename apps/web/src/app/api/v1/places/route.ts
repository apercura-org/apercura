import { connection } from "next/server";
import { answerApi } from "~/server/pro-api/handler";
import { listPlaces } from "~/server/pro-api/places";
import { placesQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/places`: docs/pro-api.md. */
export async function GET(request: Request) {
	await connection();
	return answerApi(request, "places", (api) => listPlaces(api.sql, api.query(placesQuery)));
}
