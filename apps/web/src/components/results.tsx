import { withoutTrunkZero } from "@apercura/core";
import { Badge } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { formatPhone, placeStep } from "~/lib/practitioner-view";
import { standaloneLink } from "~/lib/rhythm";
import { civilDateText } from "~/lib/schedule-text";
import { slotParts, slotTime } from "~/lib/slot-format";

/*
 * The results of a search and the practitioners of a listing, drawn the same way: a list, one
 * item per practitioner, never a table or a card. The name is the link to the page, the
 * profession under it (a neutral badge beside it in a search), then the place (its name, its
 * address) and, on the right from 768 px and under the place on a phone, what the patient can
 * do next from that place.
 */

/** What a result's next step is read from: the place shown and the practitioner's agenda. */
export type ResultPlace = {
	slug: string;
	practiceKind: string | null;
	phone: string | null;
	establishmentSlug: string | null;
	/** Next free online time, when the practitioner books online (search only). */
	nextFreeAt?: Date | null;
	bookingTimeZone?: string | null;
};

/**
 * What the patient can do next, from the place shown: book (the next free time, opening the
 * booking panel on the practitioner's page), go through the establishment, call the place, or
 * why none is possible. A link on a line of its own, never the accent: the page's one accent
 * is its search.
 */
export async function ResultAction({ locale, place }: { locale: Locale; place: ResultPlace }) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	if (place.nextFreeAt && place.bookingTimeZone) {
		const next = slotParts(new Date(place.nextFreeAt).getTime(), place.bookingTimeZone, locale);
		return (
			<Link
				href={{ pathname: "/praticien/[slug]", params: { slug: place.slug }, query: { rdv: "1" } }}
				className={`link ${standaloneLink} tabular font-semibold`}
			>
				{t("action.nextFree", { slot: `${next.dayLabel} ${slotTime(next)}` })}
			</Link>
		);
	}
	// The page's next step reads each of its places with the same rule (`actionPlan`).
	const step = placeStep({
		practiceKind: place.practiceKind,
		hasPhone: Boolean(place.phone),
		hasEstablishment: Boolean(place.establishmentSlug),
	});
	if (step === "locum") return <span className="text-ink-muted">{t("action.locum")}</span>;
	if (step === "establishment" && place.establishmentSlug) {
		return (
			<Link
				href={{ pathname: "/etablissement/[slug]", params: { slug: place.establishmentSlug } }}
				className={`link ${standaloneLink}`}
			>
				{t("action.establishment")}
			</Link>
		);
	}
	if (step === "no_phone") return <span className="text-ink-muted">{t("action.noPhone")}</span>;
	if (step === "call" && place.phone) {
		return (
			<a href={`tel:${withoutTrunkZero(place.phone)}`} className={`link ${standaloneLink} tabular`}>
				{t("action.call", { phone: formatPhone(place.phone) })}
			</a>
		);
	}
	return <span className="text-ink-muted">{t("action.page")}</span>;
}

/** An establishment's next step in a search: call it, or why that is not possible. */
export async function EstablishmentAction({
	locale,
	phone,
}: {
	locale: Locale;
	phone: string | null;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	if (!phone) return <span className="text-ink-muted">{t("action.noPhone")}</span>;
	return (
		<a href={`tel:${withoutTrunkZero(phone)}`} className={`link ${standaloneLink} tabular`}>
			{t("action.call", { phone: formatPhone(phone) })}
		</a>
	);
}

/** "Away until 20 August 2027": a practitioner away from every one of their places today. */
export async function AwayNote({
	locale,
	until,
	closes,
}: {
	locale: Locale;
	until: string;
	/** A practice or a facility closes; a person is away. */
	closes: boolean;
}) {
	const t = await getTranslations({ locale, namespace: "Schedule" });
	return (
		<span className="font-semibold text-ink">
			{t(closes ? "closedUntil" : "awayUntil", { date: civilDateText(until, locale) })}
		</span>
	);
}

/** The list of results, named by the heading of its section. */
export function ResultList({
	labelledBy,
	start,
	children,
}: {
	labelledBy: string;
	/** The rank of the first item, on a page after the first. */
	start?: number;
	children: ReactNode;
}) {
	return (
		<ol aria-labelledby={labelledBy} start={start} className="flex flex-col gap-6 md:gap-8">
			{children}
		</ol>
	);
}

/** One result: who, where, and the next step. */
export function ResultItem({
	name,
	href,
	profession,
	occupation,
	siteName,
	address,
	notes,
	action,
}: {
	name: string;
	/** The practitioner's page, or the establishment's. */
	href:
		| { pathname: "/praticien/[slug]"; params: { slug: string } }
		| { pathname: "/etablissement/[slug]"; params: { slug: string } };
	/** The profession as a neutral badge beside the name (search results). */
	profession?: string | null;
	/** The profession, and what sets the place apart (its kind, whether it takes new patients). */
	occupation?: ReactNode;
	siteName?: string | null;
	address?: string | null;
	/** Short lines about the place or the fees ("Practises outside Lyon", "2.4 km away", the sector). */
	notes?: ReactNode[];
	action: ReactNode;
}) {
	return (
		<li className="grid gap-x-8 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:items-center">
			<div className="flex min-w-0 flex-col">
				<p className="flex flex-wrap items-center gap-x-3">
					<Link href={href} className={`link ${standaloneLink} type-subtitle`}>
						{name}
					</Link>
					{profession ? <Badge>{profession}</Badge> : null}
				</p>
				{occupation ? <p className="text-meta text-ink">{occupation}</p> : null}
				<div className={`${profession ? "" : "mt-2 "}flex flex-col text-meta`}>
					{siteName ? <p className="text-ink">{siteName}</p> : null}
					{address ? <p className="text-ink-muted">{address}</p> : null}
					{notes?.map((note, index) =>
						// Notes are short fixed lines, in a fixed order.
						// biome-ignore lint/suspicious/noArrayIndexKey: their order never changes
						note ? <p key={index}>{note}</p> : null,
					)}
				</div>
			</div>
			<div className="text-meta md:text-end">{action}</div>
		</li>
	);
}
