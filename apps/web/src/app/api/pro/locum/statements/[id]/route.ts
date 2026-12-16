import { z } from "zod";
import { statementPdf } from "~/server/locum/statement-documents";
import { statementDownload } from "~/server/locum/statement-download";
import { statement } from "~/server/locum/statements";

/** Downloads a sent statement as a PDF, for either side of the engagement. */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/locum/statements/[id]">,
) {
	const { id } = await params;
	return statementDownload(request, async (db, party) => {
		if (!z.uuid().safeParse(id).success) return null;
		const found = await statement(db, { party, statementId: id, nowMs: Date.now() });
		const body = await statementPdf(found);
		return (
			body && {
				name: `releve-${found.startsOn}-${found.endsOn}.pdf`,
				type: "application/pdf",
				body,
			}
		);
	});
}
