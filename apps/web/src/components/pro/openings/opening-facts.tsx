"use client";

import type { OpeningKind } from "@apercura/core/openings";
import { Fact, FactList } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useOpeningText } from "./openings-shared";

interface OpeningTerms {
	kind: OpeningKind;
	listingSlug: string;
	available: { from: string; month: boolean } | null;
	daysPerWeek: number | null;
	description: string | null;
	software: string | null;
	secretariat: boolean | null;
	homeVisits: boolean | null;
	monthlyFeeCents: number | null;
	feePercent: number | null;
	site: {
		name: string | null;
		addressLine: string | null;
		postcode: string | null;
		town: string | null;
	} | null;
}

/** The facts of an opening: whom, where, from when, then what the practice says of it. */
export function OpeningFacts({
	terms,
	labels,
	practitioner,
	town,
	withheld,
}: {
	terms: OpeningTerms;
	labels: LocumLabels;
	/** Linked to their page when its address is known: not on the practice's own side. */
	practitioner: { name: string; slug?: string } | null;
	/** Printed when the practice keeps its address to itself. */
	town: string | null;
	/** The practice left its name out. */
	withheld: boolean;
}) {
	const t = useTranslations("Openings.facts");
	const text = useOpeningText(labels);
	const locale = toLocale(useLocale());
	const yesNo = (value: boolean | null) => (value === null ? null : value ? t("yes") : t("no"));
	const { site } = terms;
	const place = site
		? [site.name, site.addressLine, [site.postcode, site.town].filter(Boolean).join(" ")].filter(
				Boolean,
			)
		: [town].filter(Boolean);
	const cost = text.cost(terms);
	return (
		<section aria-labelledby="opening-facts" className="flex flex-col gap-4">
			<h2 id="opening-facts" className="type-title text-ink">
				{t("heading")}
			</h2>
			{withheld ? <p className="max-w-[65ch] text-body text-ink">{t("withheld")}</p> : null}
			<FactList missing={(labelsOfMissing) => t("missing", { labels: labelsOfMissing })}>
				{withheld ? null : (
					<Fact
						label={t("practitioner")}
						value={
							practitioner?.slug ? (
								<Link
									href={{ pathname: "/praticien/[slug]", params: { slug: practitioner.slug } }}
									locale={practitionerPageLocale("FR", locale)}
									className="link"
								>
									{practitioner.name}
								</Link>
							) : (
								(practitioner?.name ?? null)
							)
						}
					/>
				)}
				<Fact label={t("occupation")} value={text.occupation(terms.listingSlug)} />
				<Fact
					label={t("place")}
					value={
						place.length > 0 ? (
							<span className="flex flex-col">
								{place.map((line) => (
									<span key={line}>{line}</span>
								))}
							</span>
						) : null
					}
				/>
				<Fact label={t("available")} value={text.available(terms.available)} />
				<Fact
					label={t("days")}
					value={terms.daysPerWeek === null ? null : text.days(terms.daysPerWeek)}
				/>
				{terms.kind === "succession" ? null : (
					<Fact
						label={t("cost")}
						value={
							cost ? (
								<span className="flex flex-col">
									<span className="tabular">{cost}</span>
									<span className="text-meta text-ink-muted">{t("costNote")}</span>
								</span>
							) : null
						}
					/>
				)}
				<Fact label={t("software")} value={terms.software} />
				<Fact label={t("secretariat")} value={yesNo(terms.secretariat)} />
				<Fact label={t("homeVisits")} value={yesNo(terms.homeVisits)} />
			</FactList>
			{terms.description ? (
				<p className="max-w-[65ch] whitespace-pre-line break-words text-body text-ink">
					{terms.description}
				</p>
			) : null}
		</section>
	);
}
