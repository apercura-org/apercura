import { Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { emergencyNumbersText } from "~/lib/emergency-numbers";
import { absenceMessage } from "~/lib/schedule-text";
import type { ShownAbsence } from "~/server/schedule/read";

/**
 * The absences under way or to come within 30 days, before everything else on the page: their
 * dates, what the owner says of them, and whom to call in an emergency. Plain facts, with no
 * countdown.
 */
export async function AbsenceNotice({
	absences,
	places,
	closes,
	country,
	locale,
}: {
	absences: readonly ShownAbsence[];
	/** The page's places, to name the one an absence is about when there are several. */
	places: readonly { siteId: number; name: string }[];
	/** The page is a practice's or a facility's: it closes, a person is away. */
	closes: boolean;
	country: string;
	locale: Locale;
}) {
	if (absences.length === 0) return null;
	const t = await getTranslations({ locale, namespace: "Schedule" });
	return (
		<Notice role="none" className="-mt-4 lg:-mt-8">
			<ul className="flex flex-col gap-2">
				{absences.map((absence) => {
					const onePlace = absence.siteId !== null && places.length > 1;
					const { key, values } = absenceMessage(absence, locale, closes || onePlace);
					const place = onePlace
						? places.find((item) => item.siteId === absence.siteId)?.name
						: undefined;
					return (
						<li key={absence.id}>
							<p className="font-semibold">
								{t(key, values)}
								{place ? ` (${place})` : null}
							</p>
							{absence.note ? <p>{absence.note}</p> : null}
						</li>
					);
				})}
			</ul>
			<p className="mt-2">{t("emergency", { numbers: emergencyNumbersText(country, locale) })}</p>
		</Notice>
	);
}
