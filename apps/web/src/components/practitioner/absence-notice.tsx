import { Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { emergencyNumbersText } from "~/lib/emergency-numbers";
import { type NamedPlace, pageAbsence, replacementMessage } from "~/lib/schedule-text";
import type { ShownAbsence } from "~/server/schedule/read";

/**
 * The absences under way or to come within 30 days, before everything else on the page: their
 * dates, who receives the patients meanwhile, what the owner says of them, and whom to call in an
 * emergency. Plain facts, with no countdown.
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
	places: readonly NamedPlace[];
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
					const { key, values, place } = pageAbsence(absence, { places, closes, locale });
					const { replacement } = absence;
					const replaced = replacement ? replacementMessage(replacement, absence, locale) : null;
					const locumPage = replacement?.slug
						? getPathname({
								href: { pathname: "/praticien/[slug]", params: { slug: replacement.slug } },
								locale,
							})
						: null;
					return (
						<li key={absence.id}>
							<p className="font-semibold">
								{t(key, values)}
								{place ? ` (${place})` : null}
							</p>
							{replaced ? (
								<p>
									{t.rich(replaced.key, {
										...replaced.values,
										who: (chunks) =>
											locumPage ? (
												<a href={locumPage} className="link">
													{chunks}
												</a>
											) : (
												chunks
											),
									})}
									{replacement?.student
										? ` ${t("replacedByStudent", {
												name: replacement.name,
												profession: replacement.student,
											})}`
										: null}
								</p>
							) : null}
							{absence.note ? <p>{absence.note}</p> : null}
						</li>
					);
				})}
			</ul>
			<p className="mt-2">{t("emergency", { numbers: emergencyNumbersText(country, locale) })}</p>
		</Notice>
	);
}
