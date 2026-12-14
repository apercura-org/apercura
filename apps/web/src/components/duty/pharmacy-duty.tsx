import { dutyMarketOf } from "@apercura/core/duty";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { localDayLabel } from "~/lib/slot-format";
import { getPharmacyDuty } from "~/server/queries/duty";
import type { PlaceRef } from "~/server/queries/types";
import { DutyLink } from "./duty-link";

/**
 * A pharmacy's own duties on its page: the days the rota names it over the coming week, each with
 * its hours, and the link to every pharmacy on duty around it. Nothing when the rota does not
 * name it. Read from its own cache of five minutes (`getPharmacyDuty`, tagged with the market's
 * duty tag), so the rest of the page keeps its long one; it lists dates, never "on duty now",
 * which a copy of five minutes could get wrong.
 */
export async function PharmacyDuty({
	locale,
	country,
	practitionerId,
	department,
	commune,
}: {
	locale: Locale;
	country: string;
	practitionerId: number;
	department: PlaceRef | null;
	commune: PlaceRef | null;
}) {
	const market = dutyMarketOf(country);
	if (!market) return null;
	const days = await getPharmacyDuty(country, practitionerId);
	if (days.length === 0) return null;
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	return (
		<section aria-labelledby="duty-heading" className={rhythm.section}>
			<div className={rhythm.group}>
				<h2 id="duty-heading" className={sectionTitle}>
					{t("pharmacyHeading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t("pharmacyIntro")}</p>
			</div>
			<ul className="flex flex-col gap-1 text-body text-ink">
				{days.map((hours) => {
					return (
						<li key={hours.id} className="tabular">
							<span className="font-semibold">{localDayLabel(hours.day, locale, "long")}</span>
							{" · "}
							{hours.overnight
								? t("hoursOvernight", { start: hours.opens, end: hours.closes })
								: t("hours", { start: hours.opens, end: hours.closes })}
						</li>
					);
				})}
			</ul>
			<DutyLink locale={locale} department={department} commune={commune} />
		</section>
	);
}
