"use client";

import { type LocumDay, studentsMayReplace } from "@apercura/core/locum";
import { Fact, FactList } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { Rates, useLocumText } from "./locum-shared";

/** What a mission offers, or what an engagement copied from it. */
interface LocumTerms {
	description: string | null;
	listingSlug: string;
	retrocessionPercent: number | null;
	dailyMinimumCents: number | null;
	software: string | null;
	patientsPerDay: number | null;
	homeVisits: boolean | null;
	secretariat: boolean | null;
	housing: boolean | null;
	onCall: boolean | null;
	professionCode: string;
	/** Absent once the replacement is agreed: it is settled. */
	acceptsStudents?: boolean;
	startsOn: string;
	endsOn: string;
	days: LocumDay[];
	site: {
		name: string | null;
		addressLine: string | null;
		postcode: string | null;
		town: string | null;
	} | null;
}

/** The facts of a replacement: where, when, at what rate, then what the practice says of it. */
export function MissionFacts({
	terms,
	labels,
	replacedName,
	distanceKm,
}: {
	terms: LocumTerms;
	labels: LocumLabels;
	replacedName: string | null;
	distanceKm?: number | null;
}) {
	const t = useTranslations("Locum.facts");
	const text = useLocumText(labels);
	const yesNo = (value: boolean | null) => (value === null ? null : value ? t("yes") : t("no"));
	const { site } = terms;
	const place = site
		? [site.name, site.addressLine, [site.postcode, site.town].filter(Boolean).join(" ")].filter(
				Boolean,
			)
		: [];
	const rates = text.rates(terms);
	return (
		<div className="flex flex-col gap-10">
			<section aria-labelledby="locum-facts" className="flex flex-col gap-4">
				<h2 id="locum-facts" className="type-title text-ink">
					{t("heading")}
				</h2>
				<FactList missing={(labelsOfMissing) => t("missing", { labels: labelsOfMissing })}>
					<Fact
						label={t("replaced")}
						value={
							replacedName ? (
								<span className="flex flex-col">
									<span>{replacedName}</span>
									<span className="text-meta text-ink-muted">
										{text.occupation(terms.listingSlug)}
									</span>
								</span>
							) : null
						}
					/>
					<Fact
						label={t("place")}
						value={
							place.length > 0 ? (
								<span className="flex flex-col">
									{place.map((line) => (
										<span key={line}>{line}</span>
									))}
									{distanceKm ? (
										<span className="text-meta text-ink-muted">
											{t("distance", { km: distanceKm })}
										</span>
									) : null}
								</span>
							) : null
						}
					/>
					<Fact label={t("period")} value={text.period(terms.startsOn, terms.endsOn)} />
					<Fact label={t("rate")} value={rates.length > 0 ? <Rates lines={rates} /> : null} />
					{terms.acceptsStudents !== undefined && studentsMayReplace(terms.professionCode) ? (
						<Fact
							label={t("students")}
							value={terms.acceptsStudents ? t("studentsYes") : t("studentsNo")}
						/>
					) : null}
					<Fact label={t("software")} value={terms.software} />
					<Fact
						label={t("patientsPerDay")}
						value={terms.patientsPerDay === null ? null : String(terms.patientsPerDay)}
					/>
					<Fact label={t("homeVisits")} value={yesNo(terms.homeVisits)} />
					<Fact label={t("secretariat")} value={yesNo(terms.secretariat)} />
					<Fact label={t("housing")} value={yesNo(terms.housing)} />
					<Fact label={t("onCall")} value={yesNo(terms.onCall)} />
				</FactList>
				{terms.description ? (
					<p className="max-w-[65ch] whitespace-pre-line break-words text-body text-ink">
						{terms.description}
					</p>
				) : null}
			</section>
			<section aria-labelledby="locum-days" className="flex flex-col gap-4">
				<h2 id="locum-days" className="type-title text-ink">
					{t("days", { count: terms.days.length })}
				</h2>
				<ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
					{terms.days.map((day) => (
						<li key={day.date} className="flex flex-wrap gap-x-2 text-body text-ink">
							<span>{text.day(day.date)}</span>
							<span className="text-ink-muted">{text.part(day.part)}</span>
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}
