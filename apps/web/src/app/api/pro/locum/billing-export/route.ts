import { correctionsEnabled } from "~/server/locum/config";
import { billingCsv } from "~/server/locum/statement-csv";
import { statementDownload } from "~/server/locum/statement-download";
import { documentsOfYear } from "~/server/locum/statement-year";

/** Downloads the fee notes and credit notes issued in `?year=` as CSV, for either side. */
export async function GET(request: Request) {
	return statementDownload(request, async (db, party, query) => {
		const year = query.get("year") ?? "";
		if (!correctionsEnabled() || !/^20\d{2}$/.test(year)) return null;
		return {
			name: `notes-et-avoirs-${year}.csv`,
			type: "text/csv; charset=utf-8",
			body: billingCsv(await documentsOfYear(db, party, Number(year))),
		};
	});
}
