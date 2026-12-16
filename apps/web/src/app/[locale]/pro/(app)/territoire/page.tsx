import { SMALL_COUNT, type StatedCount } from "@apercura/core/territories";
import {
	Badge,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
	Notice,
} from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { TerritoryEditor } from "~/components/pro/territories/territory-editor";
import { TerritoryEmbedKit } from "~/components/pro/territories/territory-embed";
import { TerritoryPresentation } from "~/components/territories/territory-presentation";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import { requireProAccess } from "~/server/auth/guard";
import { territoriesOffered } from "~/server/territories/config";
import { territoryEmbed } from "~/server/territories/widget";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/territoire">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Territories" });
	return { title: t("manage.metaTitle"), robots: NO_INDEX };
}

/** `YYYY-MM-DD` (a calendar day) as a date at noon UTC, so no time zone moves it. */
const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);

/** The page of a territory, for the people who write it: its text, its frame and its figures. */
async function Territory({ locale, asked }: { locale: Locale; asked: string | undefined }) {
	if (!territoriesOffered(locale)) notFound();
	await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Territories.manage" });
	const mine = await caller.territories.mine();
	const chosen = mine.find(({ id }) => id === asked) ?? mine[0];
	if (!chosen) {
		return (
			<ProShell locale={locale} current={PRO_ROUTES.territory} title={t("title")}>
				<EmptyState title={t("none.title")} description={t("none.body")} />
			</ProShell>
		);
	}
	const territory = await caller.territories.get({ territoryId: chosen.id });
	const { name, slug, status, draft } = territory;
	const written = [
		draft.introduction,
		draft.logoUrl,
		draft.website,
		draft.contactName,
		draft.contactEmail,
		draft.contactPhone,
	].some((value) => value !== null);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.territory}
			current={PRO_ROUTES.territory}
			title={name}
			lead={t("lead")}
		>
			{mine.length > 1 ? (
				<nav aria-label={t("others")}>
					<ul className="flex flex-wrap gap-x-6">
						{mine.map(({ id, name: label }) => (
							<li key={id}>
								<Link
									href={{ pathname: PRO_ROUTES.territory, query: { id } }}
									aria-current={id === chosen.id ? "page" : undefined}
									className={`link inline-flex min-h-11 items-center ${id === chosen.id ? "font-semibold" : ""}`}
								>
									{label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
			) : null}

			<section aria-labelledby="territory-state" className="flex flex-col gap-4">
				<h2 id="territory-state" className="type-title text-ink">
					{t("stateHeading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t(`status.${status}`)}</p>
				{status === "published" ? (
					<p>
						<Link
							href={{ pathname: TERRITORY_PAGE_PATH, params: { slug } }}
							className="link inline-flex min-h-11 items-center"
						>
							{t("seePage")}
						</Link>
					</p>
				) : null}
				<p className="flex flex-wrap items-center gap-3 text-body text-ink">
					{t("textState")}
					<Badge tone={draft.status === "refused" ? "error" : "ink"}>
						{t(`draftStatus.${draft.status}`)}
					</Badge>
				</p>
				{draft.reason ? (
					<Notice tone="error" title={t("reasonTitle")} role="none">
						<span className="whitespace-pre-line">{draft.reason}</span>
					</Notice>
				) : null}
			</section>

			{/* One editor per territory: switching shows the other one's text, not the fields typed here. */}
			<TerritoryEditor key={territory.id} territoryId={territory.id} draft={draft} />

			{written ? (
				<section aria-labelledby="territory-preview" className="flex flex-col gap-4">
					<h2 id="territory-preview" className="type-title text-ink">
						{t("previewHeading")}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">{t("previewLead")}</p>
					<TerritoryPresentation
						locale={locale}
						name={name}
						introduction={draft.introduction}
						logoUrl={draft.logoUrl}
						website={draft.website}
						contactName={draft.contactName}
						contactEmail={draft.contactEmail}
						contactPhone={draft.contactPhone}
					/>
				</section>
			) : null}

			{status === "published" ? (
				<section aria-labelledby="territory-embed" className="flex max-w-2xl flex-col gap-4">
					<h2 id="territory-embed" className="type-title text-ink">
						{t("embedHeading")}
					</h2>
					<p className="text-body text-ink">{t("embedLead")}</p>
					<TerritoryEmbedKit embed={await territoryEmbed(locale, { name, slug })} />
				</section>
			) : null}

			<Figures locale={locale} territoryId={territory.id} />
		</ProShell>
	);
}

/** What the area has now and what each of the last weeks brought: counts, never a name. */
async function Figures({ locale, territoryId }: { locale: Locale; territoryId: string }) {
	const t = await getTranslations({ locale, namespace: "Territories.figures" });
	const format = await getFormatter({ locale });
	const { columns, current, weeks } = await caller.territories.figures({ territoryId });
	const stated = (count: StatedCount | undefined) =>
		count === "few" ? t("few", { limit: SMALL_COUNT }) : format.number(count ?? 0);
	return (
		<section aria-labelledby="territory-figures" className="flex flex-col gap-5">
			<h2 id="territory-figures" className="type-title text-ink">
				{t("heading")}
			</h2>
			<dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
				{columns.map((figure) => (
					<div key={figure} className="flex flex-col gap-1">
						<dt className="text-meta text-ink-muted">{t(`now.${figure}`)}</dt>
						<dd className="text-title font-medium text-ink tabular">{stated(current[figure])}</dd>
					</div>
				))}
			</dl>
			<DataTable aria-labelledby="territory-figures" stacked>
				<DataTableHeader>
					<DataTableHeaderCell>{t("week")}</DataTableHeaderCell>
					{columns.map((figure) => (
						<DataTableHeaderCell key={figure} align="end" className="hyphens-auto wrap-anywhere">
							{t(`weekly.${figure}`)}
						</DataTableHeaderCell>
					))}
				</DataTableHeader>
				<DataTableBody>
					{weeks.map((week, index) => (
						<DataTableRow key={week.id}>
							<DataTableCell rowHeader className="whitespace-nowrap">
								<span className="block font-semibold">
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
									label={t(`weekly.${figure}`)}
									align="end"
									className="tabular justify-between group-data-stacked/table:max-md:flex"
								>
									{stated(week.counts[figure])}
								</DataTableCell>
							))}
						</DataTableRow>
					))}
				</DataTableBody>
			</DataTable>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("note", { limit: SMALL_COUNT })}</p>
		</section>
	);
}

export default async function TerritoryEditorPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Asked locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}

/** The territory the address names, for someone who writes several pages. */
async function Asked({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	const { id } = await searchParams;
	return <Territory locale={locale} asked={typeof id === "string" ? id : undefined} />;
}
