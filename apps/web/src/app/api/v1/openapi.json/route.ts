import { connection } from "next/server";
import { proApiEnabled } from "~/server/pro-api/config";
import { apiNotFound, jsonWithEtag } from "~/server/pro-api/handler";
import { openApiDocument } from "~/server/pro-api/openapi";
import { problemResponse } from "~/server/pro-api/problem";

/** `GET /api/v1/openapi.json`: the description of the API, readable without a key. */
export async function GET(request: Request) {
	await connection();
	if (!proApiEnabled()) return problemResponse(apiNotFound());
	return jsonWithEtag(request, openApiDocument(), { "Cache-Control": "public, max-age=3600" });
}
