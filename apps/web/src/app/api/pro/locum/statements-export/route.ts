import { statementsCsv } from "~/server/locum/statement-csv";
import { statementDownload } from "~/server/locum/statement-download";
import { acceptedStatements } from "~/server/locum/statement-year";

/** Downloads the statements accepted in `?year=` as CSV, for the accountant of either side. */
export async function GET(request: Request) {
	return statementDownload(request, async (db, party, query) => {
		const year = query.get("year") ?? "";
		if (!/^20\d{2}$/.test(year)) return null;
		return {
			name: `releves-${year}.csv`,
			type: "text/csv; charset=utf-8",
			body: statementsCsv(await acceptedStatements(db, party, Number(year))),
		};
	});
}
