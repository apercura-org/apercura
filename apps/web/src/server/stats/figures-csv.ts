import type { getTranslations } from "next-intl/server";
import { csvFile, csvText } from "../csv";
import type { PlatformFigures } from "./platform-figures";

type Translate = Awaited<ReturnType<typeof getTranslations<"Admin.figures">>>;

/** The table of the weeks, as the page shows it: the first row is the week that is not over. */
export function figuresCsv({ columns, weeks }: PlatformFigures, t: Translate): string {
	const header = [
		t("columns.week"),
		t("csv.monday"),
		t("csv.sunday"),
		t("csv.state"),
		...columns.map((figure) => t(`columns.${figure}`)),
	];
	return csvFile([
		header.map(csvText),
		...weeks.map((week, index) => [
			week.id,
			week.monday,
			week.sunday,
			csvText(t(index === 0 ? "ongoing" : "csv.over")),
			...columns.map((figure) => String(week.counts[figure] ?? 0)),
		]),
	]);
}
