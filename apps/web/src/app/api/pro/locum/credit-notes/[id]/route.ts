import { z } from "zod";
import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { creditNote } from "~/server/locum/statement-billing";
import { creditNotePdf } from "~/server/locum/statement-documents";
import { statementDownload } from "~/server/locum/statement-download";

/** Downloads the credit note that cancels the fee note of a statement, named by that statement. */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/locum/credit-notes/[id]">,
) {
	const { id } = await params;
	return statementDownload(request, async (db, party) => {
		if (!z.uuid().safeParse(id).success) return null;
		const found = await creditNote(db, { party, statementId: id, nowMs: Date.now() });
		const body = await creditNotePdf(found);
		return (
			body && {
				name: `avoir-${feeNoteNumber(found.note.number)}.pdf`,
				type: "application/pdf",
				body,
			}
		);
	});
}
