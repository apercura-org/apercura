import {
	buttonClass,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
} from "@apercura/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { CURRENT_FIGURES } from "~/server/stats/platform-figures";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/chiffres">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	return { title: t("figures.metaTitle"), robots: NO_INDEX };
}

/** `YYYY-MM-DD` (a calendar day) as a date at noon UTC, so no time zone moves it. */
const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);

async function Figures({ locale }: { locale: Locale }) {
	await requirePlatformAdminPage(locale);
	const t = await getTranslations({ locale, namespace: "Admin.figures" });
	const format = await getFormatter({ locale });
	const { current, columns, weeks } = await caller.admin.figures();
	return (
		<ProShell locale={locale} current={PRO_ROUTES.adminFigures} title={t("title")} lead={t("lead")}>
			<section aria-labelledby="figures-now" className="flex flex-col gap-5">
				<h2 id="figures-now" className="type-title text-ink">
					{t("nowHeading")}
				</h2>
				<dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
					{CURRENT_FIGURES.map((figure) => {
						const count = current[figure];
						return count === undefined ? null : (
							<div key={figure} className="flex flex-col gap-1">
								<dt className="text-meta text-ink-muted">{t(`now.${figure}`)}</dt>
								<dd className="text-title font-medium text-ink tabular">{format.number(count)}</dd>
							</div>
						);
					})}
				</dl>
			</section>

			<section aria-labelledby="figures-weeks" className="flex flex-col gap-5">
				<h2 id="figures-weeks" className="type-title text-ink">
					{t("weeksHeading", { count: weeks.length })}
				</h2>
				<DataTable aria-labelledby="figures-weeks" stacked>
					<DataTableHeader>
						<DataTableHeaderCell>{t("columns.week")}</DataTableHeaderCell>
						{columns.map((figure) => (
							// Seven columns of long words: the table fits beside the menu whatever the language.
							<DataTableHeaderCell key={figure} align="end" className="hyphens-auto wrap-anywhere">
								{t(`columns.${figure}`)}
							</DataTableHeaderCell>
						))}
					</DataTableHeader>
					<DataTableBody>
						{weeks.map((week, index) => (
							<DataTableRow key={week.id}>
								<DataTableCell rowHeader className="whitespace-nowrap">
									<span className="block font-semibold">{t("week", { number: week.number })}</span>
									<span className="block text-meta text-ink-muted">
										{format.dateTimeRange(dayDate(week.monday), dayDate(week.sunday), {
											day: "numeric",
											month: "short",
											timeZone: "UTC",
										})}
									</span>
									{index === 0 ? <span className="block text-meta">{t("ongoing")}</span> : null}
								</DataTableCell>
								{columns.map((figure) => (
									<DataTableCell
										key={figure}
										label={t(`columns.${figure}`)}
										align="end"
										// Stacked, the figure sits on the line of its name: a week stays short to read.
										className="tabular justify-between group-data-stacked/table:max-md:flex"
									>
										{format.number(week.counts[figure] ?? 0)}
									</DataTableCell>
								))}
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("note")}</p>
				<div>
					<a href={`/api/admin/figures?locale=${locale}`} className={buttonClass("ink")} download>
						{t("download")}
					</a>
				</div>
			</section>
		</ProShell>
	);
}

export default async function AdminFiguresPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Figures locale={locale} />
		</Suspense>
	);
}
