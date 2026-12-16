import { connection } from "next/server";
import { readEstablishment } from "~/server/pro-api/directory";
import { answerApi } from "~/server/pro-api/handler";
import { establishmentQuery } from "~/server/pro-api/schemas";

/** `GET /api/v1/establishments/{id}`: a FINESS number (or its register's), or a page's slug. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
	await connection();
	const { id } = await params;
	return answerApi(request, "establishments", (api) =>
		readEstablishment(api.sql, api.query(establishmentQuery).country, id),
	);
}
