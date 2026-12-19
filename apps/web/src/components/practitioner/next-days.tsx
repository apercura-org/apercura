import { DATED_VIEW_SHOWN, type OpeningRange, showsRangeKinds } from "@apercura/core/schedule";
import { ChevronDownIcon } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { standaloneLink } from "~/lib/rhythm";
import { dayText, isWholeDay, rangeText, timeText } from "~/lib/schedule-text";
import type { PlaceDay, PlaceHours } from "~/server/schedule/read";

type ScheduleT = Awaited<ReturnType<typeof getTranslations<"Schedule">>>;

/**
 * The ranges of a day, one a line: what the eye reads ("09:00–12:30"), what a screen reader says
 * ("from 09:00 to 12:30"), and what each is for when the place states more than one kind.
 */
export function Ranges({
	ranges,
	labelled,
	locale,
	t,
}: {
	ranges: readonly OpeningRange[];
	/** Each range says what it is for: the place states a kind other than the default. */
	labelled: boolean;
	locale: Locale;
	t: ScheduleT;
}) {
	if (isWholeDay(ranges) && !labelled) return <span>{t("allDay")}</span>;
	return (
		<span className="flex flex-col">
			{ranges.map((range) => (
				<span key={range.start}>
					<span aria-hidden="true" className="tabular">
						{rangeText(range, locale)}
					</span>
					<span className="sr-only">
						{t("rangeSpoken", {
							start: timeText(range.start, locale),
							end: timeText(range.end, locale),
						})}
					</span>
					{labelled ? (
						<span className="text-ink-muted"> · {t(`kind.${range.kind ?? "appointment"}`)}</span>
					) : null}
				</span>
			))}
		</span>
	);
}

/** Whether a place's ranges say what they are for: one of them, in the week or ahead, is not the default. */
export const labelsKinds = (hours: Pick<PlaceHours, "week" | "days">): boolean =>
	showsRangeKinds([
		...Object.values(hours.week).flat(),
		...hours.days.flatMap((day) => day.ranges),
	]);

function DayRow({
	day,
	labelled,
	closes,
	locale,
	t,
}: {
	day: PlaceDay;
	labelled: boolean;
	closes: boolean;
	locale: Locale;
	t: ScheduleT;
}) {
	const status =
		day.status === "absent"
			? closes
				? t("closed")
				: t("day.absent")
			: day.status === "holiday"
				? t("day.holiday")
				: day.status === "closed"
					? t("closed")
					: day.status === "exception"
						? day.ranges.length === 0
							? t("day.exceptionClosed")
							: t("day.exceptionOpen")
						: // Open on a public holiday: said, as patients would not expect it.
							day.holiday
							? t("day.holidayOpen")
							: null;
	const shut = day.ranges.length === 0;
	const locumPage = day.locum?.slug
		? getPathname({
				href: { pathname: "/praticien/[slug]", params: { slug: day.locum.slug } },
				locale,
			})
		: null;
	return (
		<div className="grid grid-cols-[minmax(7rem,2fr)_3fr] gap-x-3">
			<dt>
				<time dateTime={day.date}>
					<span aria-hidden="true">{dayText(day.date, locale, "short")}</span>
					<span className="sr-only">{dayText(day.date, locale, "long")}</span>
				</time>
			</dt>
			<dd className="flex flex-col">
				{status ? (
					<span className={shut ? "text-ink-muted" : "font-semibold"}>{status}</span>
				) : null}
				{shut ? null : <Ranges ranges={day.ranges} labelled={labelled} locale={locale} t={t} />}
				{day.status === "exception" && day.note ? <span>{day.note}</span> : null}
				{day.locum ? (
					<span>
						{t.rich("day.locum", {
							name: day.locum.name,
							who: (chunks) =>
								locumPage ? (
									<a href={locumPage} className="link">
										{chunks}
									</a>
								) : (
									chunks
								),
						})}
					</span>
				) : null}
			</dd>
		</div>
	);
}

/**
 * The days ahead at a place, by date, each with what it is: open and when, closed, a public
 * holiday, special hours, the practitioner away, a locum. The first week shows, the next behind a
 * disclosure that works without JavaScript. "Today" is the server's day at the place: the page is
 * expired at its midnight, never computed in the browser. Never whether the place is open now.
 */
export async function NextDays({
	hours,
	closes,
	locale,
}: {
	hours: PlaceHours;
	/** A practice's or a facility's page: its days of absence read closed, a person is away. */
	closes: boolean;
	locale: Locale;
}) {
	const t = await getTranslations({ locale, namespace: "Schedule" });
	const labelled = labelsKinds(hours);
	const list = (days: readonly PlaceDay[]) => (
		<dl className="flex flex-col gap-1">
			{days.map((day) => (
				<DayRow
					key={day.date}
					day={day}
					labelled={labelled}
					closes={closes}
					locale={locale}
					t={t}
				/>
			))}
		</dl>
	);
	const later = hours.days.slice(DATED_VIEW_SHOWN);
	return (
		<div className="flex flex-col gap-2">
			{list(hours.days.slice(0, DATED_VIEW_SHOWN))}
			{later.length > 0 ? (
				<details className="group">
					<summary
						className={`${standaloneLink} cursor-pointer list-none gap-2 rounded-field text-ink [&::-webkit-details-marker]:hidden`}
					>
						<ChevronDownIcon className="size-5 group-open:rotate-180" />
						{t("moreDays")}
					</summary>
					{list(later)}
				</details>
			) : null}
		</div>
	);
}
