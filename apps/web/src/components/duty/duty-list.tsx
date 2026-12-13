import { withoutTrunkZero } from "@apercura/core";
import { PhoneIcon } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { dutyHours } from "~/lib/duty-view";
import { euphonic } from "~/lib/euphony";
import { placeName } from "~/lib/places";
import { formatPhone } from "~/lib/practitioner-view";
import { standaloneLink } from "~/lib/rhythm";
import type { DutyEntry } from "~/server/queries/duty";

/*
 * The pharmacies on duty, drawn like the results of a search (`ResultItem`): a list, one item per
 * duty, never a table or a card. The name, linked to the pharmacy's page when the rota names one
 * that is published, its hours in the market's time zone, its address, and on the right from
 * 768 px (under the address on a phone) the call, a 44 px target. No directions: the pharmacy's
 * page has them, read from its geocoded address, which a rota does not give.
 */

/** The list of duties, named by the heading above it. */
export async function DutyList({
	locale,
	labelledBy,
	entries,
	timeZone,
	mode,
	today,
}: {
	locale: Locale;
	labelledBy: string;
	entries: readonly DutyEntry[];
	timeZone: string;
	/** `now`: the duties on now, printed with their end; `day`: a day's, with their hours. */
	mode: "now" | "day";
	/** The local day of the request (`YYYY-MM-DD`), to say when a duty on now ends tomorrow. */
	today: string;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	return (
		<ul aria-labelledby={labelledBy} className="flex flex-col gap-6 md:gap-8">
			{entries.map((entry) => {
				const hours = dutyHours(entry, timeZone);
				const endDay = new Intl.DateTimeFormat("en-CA", {
					timeZone,
					year: "numeric",
					month: "2-digit",
					day: "2-digit",
				}).format(entry.endsAt - 1);
				const when =
					mode === "now"
						? endDay === today
							? t("until", { time: hours.closes })
							: t("untilNextDay", { time: hours.closes })
						: hours.overnight
							? t("hoursOvernight", { start: hours.opens, end: hours.closes })
							: t("hours", { start: hours.opens, end: hours.closes });
				// The town after the address, unless the rota's address already ends with it.
				const town = placeName(entry.place, locale);
				const address = entry.address?.endsWith(town)
					? entry.address
					: [entry.address, town].filter(Boolean).join(", ");
				return (
					<li
						key={entry.id}
						className="grid gap-x-8 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:items-center"
					>
						<div className="flex min-w-0 flex-col">
							<p>
								{entry.page ? (
									<Link
										href={{ pathname: "/praticien/[slug]", params: { slug: entry.page.slug } }}
										className={`link ${standaloneLink} type-subtitle`}
									>
										{entry.name}
									</Link>
								) : (
									<span className={`${standaloneLink} type-subtitle text-ink`}>{entry.name}</span>
								)}
							</p>
							<div className="flex flex-col text-meta">
								<p className="tabular font-semibold text-ink">{when}</p>
								{address ? <p className="text-ink-muted">{address}</p> : null}
							</div>
						</div>
						<div className="text-meta md:text-end">
							{entry.phone ? (
								<a
									href={`tel:${withoutTrunkZero(entry.phone)}`}
									className={`link ${standaloneLink} tabular`}
								>
									<PhoneIcon className="me-2 inline size-[1.1em] align-[-0.15em]" />
									{t("call", { phone: formatPhone(entry.phone) })}
								</a>
							) : (
								<span className="text-ink-muted">{t("noPhone")}</span>
							)}
						</div>
					</li>
				);
			})}
		</ul>
	);
}
