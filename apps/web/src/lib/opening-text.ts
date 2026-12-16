import type { OpeningKind } from "@apercura/core/openings";
import type { useFormatter, useTranslations } from "next-intl";
import { noonOf, parseIsoDate } from "./agenda-time";
import type { LocumLabels } from "./locum-labels";

interface Titled {
	kind: OpeningKind;
	listingSlug: string;
	town: string | null;
}

/** The words an opening is told in, the same in the practitioner space and on the public page. */
export function openingText(
	t: ReturnType<typeof useTranslations<"Openings.common">>,
	format: ReturnType<typeof useFormatter>,
	labels: LocumLabels,
) {
	const occupation = (slug: string) => labels[slug] ?? slug;
	const month = (iso: string) => {
		const parsed = parseIsoDate(iso);
		return parsed
			? format.dateTime(noonOf(parsed), { timeZone: "UTC", month: "long", year: "numeric" })
			: iso;
	};
	return {
		occupation,
		month,
		/** What is looked for, for whom and where. */
		title: ({ kind, listingSlug, town }: Titled) =>
			town
				? t("title", { kind: t(`kind.${kind}`), occupation: occupation(listingSlug), town })
				: t("titleNoTown", { kind: t(`kind.${kind}`), occupation: occupation(listingSlug) }),
		/** "As soon as possible", a month or a day. */
		available: (available: { from: string; month: boolean } | null) => {
			if (!available) return t("asap");
			if (available.month) return t("fromMonth", { month: month(available.from) });
			const parsed = parseIsoDate(available.from);
			return parsed
				? t("fromDay", {
						date: format.dateTime(noonOf(parsed), {
							timeZone: "UTC",
							day: "numeric",
							month: "long",
							year: "numeric",
						}),
					})
				: available.from;
		},
		days: (daysPerWeek: number) => t("daysPerWeek", { days: daysPerWeek }),
		/** What the practice asks for, or null when it does not say. */
		cost: (opening: { monthlyFeeCents: number | null; feePercent: number | null }) => {
			if (opening.monthlyFeeCents !== null) {
				return t("monthlyFee", {
					amount: format.number(opening.monthlyFeeCents / 100, {
						style: "currency",
						currency: "EUR",
						maximumFractionDigits: opening.monthlyFeeCents % 100 === 0 ? 0 : 2,
					}),
				});
			}
			return opening.feePercent === null
				? null
				: t("feePercent", {
						percent: format.number(opening.feePercent / 100, {
							style: "percent",
							maximumFractionDigits: 2,
						}),
					});
		},
		date: (date: Date) =>
			format.dateTime(date, {
				timeZone: "Europe/Paris",
				day: "numeric",
				month: "long",
				year: "numeric",
			}),
	};
}
