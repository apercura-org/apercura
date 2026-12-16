import { z } from "zod";
import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { feeNote } from "~/server/locum/statement-billing";
import { feeNotePdf } from "~/server/locum/statement-documents";
import { statementDownload } from "~/server/locum/statement-download";

/** Downloads the fee note of a statement, named by that statement, for either side. */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/locum/fee-notes/[id]">,
) {
	const { id } = await params;
	return statementDownload(request, async (db, party) => {
		if (!z.uuid().safeParse(id).success) return null;
		const found = await feeNote(db, { party, statementId: id, nowMs: Date.now() });
		const body = await feeNotePdf(found);
		return (
			body && {
				name: `note-honoraires-${feeNoteNumber(found.note.number)}.pdf`,
				type: "application/pdf",
				body,
			}
		);
	});
}
