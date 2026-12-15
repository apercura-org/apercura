import { hasOpeningHours, ISO_WEEKDAYS } from "@apercura/core/schedule";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { isWholeDay, rangeText, weekdayLabel } from "~/lib/schedule-text";
import type { PlaceHours } from "~/server/schedule/read";

/**
 * The hours the owner states for one place: the seven days, those without hours closed, then
 * what applies to all of them. Never whether the place is open now: the page is cached, and the
 * reader's clock is not the place's.
 */
export async function OpeningHours({ hours, locale }: { hours: PlaceHours; locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "Schedule" });
	return (
		<>
			{hasOpeningHours(hours.week) ? (
				<ul className="flex flex-col gap-1">
					{ISO_WEEKDAYS.map((weekday) => {
						const ranges = hours.week[weekday] ?? [];
						return (
							<li key={weekday} className="grid grid-cols-[minmax(6.5rem,2fr)_3fr] gap-x-3">
								<span>{weekdayLabel(weekday, locale)}</span>
								{ranges.length === 0 ? (
									<span className="text-ink-muted">{t("closed")}</span>
								) : isWholeDay(ranges) ? (
									<span>{t("allDay")}</span>
								) : (
									<span className="flex flex-col tabular">
										{ranges.map((range) => (
											<span key={range.start}>{rangeText(range, locale)}</span>
										))}
									</span>
								)}
							</li>
						);
					})}
				</ul>
			) : null}
			{hours.byAppointmentOnly ? <p className="mt-1">{t("byAppointment")}</p> : null}
			{hours.note ? <p className="mt-1">{hours.note}</p> : null}
		</>
	);
}
