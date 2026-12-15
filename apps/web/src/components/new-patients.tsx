import { getTranslations } from "next-intl/server";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { newPatientsKey } from "~/lib/new-patients-text";
import { standaloneLink } from "~/lib/rhythm";
import { civilDateText } from "~/lib/schedule-text";
import { getResultSchedules } from "~/server/queries/schedule";
import type { PlaceNewPatients } from "~/server/schedule/read";
import type { NewPatientsFilter } from "~/server/search-outcome";

/*
 * Whether new patients are taken, as the owner of a page states it: a dated fact, the same for
 * everyone, which never moves a result up or down.
 */

/** The line of a result card: "Takes new patients · Stated on 3 August 2027". */
export async function NewPatientsNote({
	locale,
	statement,
}: {
	locale: Locale;
	statement: PlaceNewPatients;
}) {
	const t = await getTranslations({ locale, namespace: "Schedule.newPatients" });
	return (
		<span className="text-ink">
			{t(newPatientsKey(statement.status, statement.asFamilyDoctor))}
			<span className="text-ink-muted">
				{" · "}
				{t("statedOn", { date: civilDateText(statement.statedOn, locale) })}
			</span>
		</span>
	);
}

/** The same of a place on the practitioner's page, as the value of a fact. */
export async function NewPatientsStatement({
	locale,
	statement,
}: {
	locale: Locale;
	statement: PlaceNewPatients;
}) {
	const t = await getTranslations({ locale, namespace: "Schedule.newPatients" });
	return (
		<>
			<span className="font-semibold">
				{t(newPatientsKey(statement.status, statement.asFamilyDoctor))}
			</span>
			<span className="mt-1 block text-meta text-ink-muted">
				{t("statedOn", { date: civilDateText(statement.statedOn, locale) })}
			</span>
		</>
	);
}

type SearchParams = Record<string, string>;

/** The search `query` with the filter on new patients, on its first page. */
export const newPatientsSearch = (query: SearchParams) => ({
	pathname: "/recherche" as const,
	query: { ...query, nouveaux: "1" },
});

/**
 * The filter "takes new patients" over the results: a link, so it works without JavaScript, and
 * how many of the results it can speak for. It keeps some of the results and moves none.
 */
export async function NewPatientsFilterLine({
	locale,
	filter,
	query,
}: {
	locale: Locale;
	filter: NewPatientsFilter;
	/** The search's own parameters, without the filter nor the page. */
	query: SearchParams;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const tPage = await getTranslations({ locale, namespace: "PractitionerPage" });
	const link = `link ${standaloneLink} font-semibold`;
	return (
		<div className="flex flex-col text-meta">
			<p className="flex flex-wrap items-center gap-x-4">
				{filter.on ? (
					<>
						<span className="font-semibold text-ink">{t("newPatients.filter")}</span>
						<Link href={{ pathname: "/recherche", query }} className={link}>
							{t("newPatients.all")}
						</Link>
					</>
				) : (
					<Link href={newPatientsSearch(query)} className={link} rel="nofollow" prefetch={false}>
						{t("newPatients.filter")}
					</Link>
				)}
			</p>
			<p className="max-w-[65ch] text-ink-muted">
				{filter.stated === null
					? tPage("slovenia.source")
					: t("newPatients.stated", { count: filter.stated })}
			</p>
		</div>
	);
}

/**
 * A listing page's way to the same filter, which only a search applies. Shown once someone on the
 * page has stated it: until then the filter could only answer that nobody has.
 */
export async function NewPatientsSearchLink({
	locale,
	query,
	ids,
	listed,
}: {
	locale: Locale;
	query: SearchParams;
	/** The practitioners the page lists. */
	ids: number[];
	/** A public list says it for every practitioner (Slovenia): nothing depends on who stated it. */
	listed: boolean;
}) {
	if (!listed) {
		const schedules = ids.length > 0 ? Object.values(await getResultSchedules(ids)) : [];
		if (!schedules.some((schedule) => schedule.newPatients.length > 0)) return null;
	}
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	return (
		<p className="flex flex-wrap items-center gap-x-4 text-meta">
			<Link
				href={newPatientsSearch(query)}
				className={`link ${standaloneLink} font-semibold`}
				rel="nofollow"
				prefetch={false}
			>
				{t("newPatients.filter")}
			</Link>
			{listed ? null : <span className="text-ink-muted">{t("newPatients.few")}</span>}
		</p>
	);
}
