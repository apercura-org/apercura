import { type DutyMarket, dutyBoard } from "@apercura/core/duty";
import { EmptyState, Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { JsonLd } from "~/components/json-ld";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { getPathname, type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { dutyAreas, dutyPharmacies } from "~/lib/duty-view";
import { euphonic } from "~/lib/euphony";
import { type PlaceText, placeName } from "~/lib/places";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { CONTENT_LANGUAGES } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { localDayLabel, slotParts, slotTime } from "~/lib/slot-format";
import {
	breadcrumbNode,
	dutyListNode,
	graph,
	ids,
	practitionerSubjectId,
	webPageNode,
} from "~/lib/structured-data";
import { type DutyEntries, dutySourcesOf } from "~/server/queries/duty";
import { DutyList } from "./duty-list";

/**
 * A page of on-duty pharmacies: the market's, a department's or a commune's. Rendered for each
 * request from the cached slots, so "on duty now" is the time of the request: no JavaScript, the
 * same HTML for every visitor at that minute. The notice comes first (call before going; the
 * emergency numbers), then the pharmacies on duty now, the days ahead, the areas, and what the
 * rota does not say (its hours are the law's) with its source.
 */
export async function DutyBoardPage({
	locale,
	country,
	market,
	href,
	trail,
	place,
	data,
	now,
	areas,
	emptyLink,
	children,
}: {
	locale: Locale;
	country: string;
	market: DutyMarket;
	href: Href;
	trail: TrailItem[];
	/** The area in the page's sentences ("Cyprus", "Larnaca"). */
	place: PlaceText;
	data: DutyEntries;
	/** The instant of the request (UTC ms). */
	now: number;
	/** The areas the page links to: the departments of a market, the communes of a department. */
	areas: "department" | "place" | null;
	/** Where to look when the page has no duty ahead (a commune's department). */
	emptyLink?: { href: Href; label: string };
	/** More sections, before the rota's source (a market's hub: who to ask where no rota is read). */
	children?: ReactNode;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const timeZone = market.timeZone;
	const board = dutyBoard(data.entries, now, timeZone);
	const hasAhead = board.now.length > 0 || board.days.some((day) => day.slots.length > 0);
	const title = t("title", place);
	const url = absoluteUrl(href, locale);
	const origin = siteOrigin();
	const clock = slotParts(now, timeZone, locale);
	const nextSlot = board.next[0];
	const next = nextSlot ? slotParts(nextSlot.startsAt, timeZone, locale) : null;
	const tomorrow = board.days[1]?.date;
	const dayTitle = (date: string) =>
		date === board.today
			? t("today", { date: localDayLabel(date, locale, "long") })
			: date === tomorrow
				? t("tomorrow", { date: localDayLabel(date, locale, "long") })
				: localDayLabel(date, locale, "long");
	const shown = [...board.now, ...board.days.flatMap((day) => day.slots)];
	const unique = [...new Map(shown.map((entry) => [entry.id, entry])).values()];
	const professionCode = market.pharmacyProfessions[0] ?? "";
	const pharmacies = dutyPharmacies(unique, {
		url,
		country,
		timeZone,
		pageUrl: (slug) =>
			`${origin}${getPathname({ href: { pathname: "/praticien/[slug]", params: { slug } }, locale })}`,
		pageId: (pageUrl) => practitionerSubjectId(pageUrl, professionCode),
		fragmentId: ids.dutyPharmacy,
	});
	const areaList = areas ? dutyAreas(data.entries, areas, now, timeZone, locale) : [];
	// The rotas the page's slots come from (a Spanish city's page credits its own city's), else
	// every rota of the market.
	const sources = dutySourcesOf(country, data.entries);
	const fetched = data.fetchedAt ? Date.parse(data.fetchedAt) : null;
	const fetchedParts = fetched === null ? null : slotParts(fetched, timeZone, locale);
	const numbers = new Intl.ListFormat(locale, { type: "disjunction" }).format(
		market.emergencyNumbers,
	);

	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					webPageNode({
						url,
						origin,
						name: title,
						language: CONTENT_LANGUAGES[locale],
						type: "CollectionPage",
						hasBreadcrumb: true,
						mainEntity: pharmacies.length > 0 ? ids.list(url) : undefined,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					...(pharmacies.length > 0 ? [dutyListNode({ url, name: title, pharmacies })] : []),
				])}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={title}
				lead={t("lead")}
				meta={
					<Notice role="none" className="mt-2 max-w-[65ch]">
						{t("notice", { numbers })}
					</Notice>
				}
			>
				<PageSection
					id="now-heading"
					title={t("nowHeading")}
					intro={t("nowIntro", { time: slotTime(clock), date: clock.dateNoYear })}
				>
					{board.now.length > 0 ? (
						<DutyList
							locale={locale}
							labelledBy="now-heading"
							entries={board.now}
							timeZone={timeZone}
							mode="now"
							today={board.today}
						/>
					) : (
						<div className={rhythm.group}>
							<p className="type-subtitle text-ink">{t("noneNowTitle")}</p>
							<p className="text-body text-ink">
								{next
									? t("noneNowNext", { date: next.dateNoYear, time: slotTime(next) })
									: t("noneNowLater")}
							</p>
						</div>
					)}
				</PageSection>

				{hasAhead ? (
					<PageSection id="week-heading" title={t("weekHeading")} intro={t("weekIntro")}>
						<div className={rhythm.blocks}>
							{board.days.map((day) => (
								<div key={day.date} className={rhythm.group}>
									<h3 id={`day-${day.date}`} className="type-subtitle text-ink">
										{dayTitle(day.date)}
									</h3>
									{day.slots.length > 0 ? (
										<DutyList
											locale={locale}
											labelledBy={`day-${day.date}`}
											entries={day.slots}
											timeZone={timeZone}
											mode="day"
											today={board.today}
										/>
									) : (
										<p className="text-body text-ink-muted">{t("noDuty")}</p>
									)}
								</div>
							))}
						</div>
					</PageSection>
				) : (
					<EmptyState
						title={t("emptyTitle")}
						description={t("emptyBody")}
						action={
							emptyLink ? (
								<Link href={emptyLink.href} className={`link ${standaloneLink}`}>
									{emptyLink.label}
								</Link>
							) : undefined
						}
					/>
				)}

				{areaList.length > 0 ? (
					<PageSection
						id="areas-heading"
						title={areas === "department" ? t("areasHeading") : t("townsHeading")}
						intro={areas === "department" ? t("areasIntro") : t("townsIntro")}
					>
						<ul
							aria-labelledby="areas-heading"
							className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3"
						>
							{areaList.map((area) => {
								const target: Href =
									areas === "department"
										? {
												pathname: "/pharmacie-de-garde/[dept]",
												params: { dept: area.place.slug },
											}
										: {
												pathname: "/pharmacie-de-garde/[dept]/[commune]",
												params: { dept: area.department.slug, commune: area.place.slug },
											};
								const next =
									area.status === "next" ? slotParts(area.startsAt, timeZone, locale) : null;
								return (
									<li key={area.place.id} className="flex flex-col pb-2">
										<Link href={target} className={`link ${standaloneLink}`}>
											{placeName(area.place, locale)}
										</Link>
										<span className="text-meta text-ink-muted">
											{t("status", {
												status: area.status,
												date: next ? `${next.dayLabel} ${slotTime(next)}` : "",
											})}
										</span>
									</li>
								);
							})}
						</ul>
					</PageSection>
				) : null}

				{children}

				<div className={`${rhythm.group} max-w-[65ch]`}>
					{sources.map((source) => {
						// The rota's own limits, one text per rota (its hours are the law's in Cyprus).
						const key = `hoursNote.${source.id}` as "hoursNote.cy-diimereyonta";
						return t.has(key) ? (
							<p key={source.id} className="text-body text-ink">
								{t(key)}
							</p>
						) : null;
					})}
					<p className="flex flex-wrap gap-x-5 gap-y-0.5 pt-2 text-meta text-ink-muted">
						{sources.map((source) => (
							<span key={source.id}>
								<span className="type-caption me-1.5 text-ink">{t("sourceLabel")}</span>
								<a
									href={source.url}
									className="text-ink-muted underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
								>
									{source.attribution ?? `${source.name}: ${source.publisher}`}
									<span className="sr-only"> ({tSite("externalLink")})</span>
								</a>
							</span>
						))}
						{fetched !== null && fetchedParts ? (
							<span>
								<span className="type-caption me-1.5 text-ink">{t("updatedLabel")}</span>
								<time dateTime={new Date(fetched).toISOString()}>
									{`${fetchedParts.date}, ${slotTime(fetchedParts)}`}
								</time>
							</span>
						) : null}
					</p>
				</div>
			</PageFrame>
		</PublicPage>
	);
}
