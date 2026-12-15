import {
	computeRetrocession,
	FULL_SHARE_BPS,
	type RetrocessionInput,
	type RetrocessionSplit,
} from "@apercura/core/retrocession";
import { Fact, FactList } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";

/** Money and shares as the page's language writes them. */
export function retrocessionFormat(locale: Locale) {
	const money = new Intl.NumberFormat(LOCALE_TAGS[locale], { style: "currency", currency: "EUR" });
	const percent = new Intl.NumberFormat(LOCALE_TAGS[locale], {
		style: "percent",
		maximumFractionDigits: 2,
	});
	return {
		money: (cents: number) => money.format(cents / 100),
		percent: (bps: number) => percent.format(bps / FULL_SHARE_BPS),
	};
}

/** An operator never ends a line: it stays with the amount after it. */
const PLUS = "+\u00a0";
const MINUS = "−\u00a0";

/**
 * A split as its two amounts, then every step of the calculation in figures. Printed on the
 * server for the worked example and in the browser for the visitor's own figures.
 */
export function RetrocessionBreakdown({ input }: { input: RetrocessionInput }) {
	const t = useTranslations("Retrocession.breakdown");
	const { money, percent } = retrocessionFormat(useLocale() as Locale);
	const { fees, travel, daily, total } = computeRetrocession(input);

	/** "a + b − c", each amount with its sign. */
	const sumOf = (amounts: readonly number[]) =>
		amounts
			.map((cents, index) => {
				if (index === 0) return money(cents);
				return `${cents < 0 ? MINUS : PLUS}${money(Math.abs(cents))}`;
			})
			.join(" ");
	const splitLines = (split: RetrocessionSplit, shareBps: number) => [
		t("locum", {
			sum: `${money(split.totalCents)} × ${percent(shareBps)}`,
			amount: money(split.locumCents),
		}),
		t("owner", {
			sum: `${money(split.totalCents)} ${MINUS}${money(split.locumCents)}`,
			amount: money(split.ownerCents),
		}),
	];

	const steps: { key: "fees" | "travel" | "daily" | "result"; lines: string[] }[] = [
		{
			key: "fees",
			lines: [
				...(input.feeLinesCents.length > 1
					? [t("sum", { sum: sumOf(input.feeLinesCents), total: money(fees.totalCents) })]
					: []),
				...splitLines(fees, input.locumShareBps),
			],
		},
	];
	if (travel && input.travel) {
		steps.push({ key: "travel", lines: splitLines(travel, input.travel.locumShareBps) });
	}
	if (daily && input.daily) {
		steps.push({
			key: "daily",
			lines: [
				t(daily.paidTo === "locum" ? "dailyToLocum" : "dailyToOwner", {
					sum: `${money(input.daily.amountCents)} × ${input.daily.days}`,
					total: money(daily.totalCents),
				}),
			],
		});
	}
	const toLocum = daily ? [daily.paidTo === "locum" ? daily.totalCents : -daily.totalCents] : [];
	const parts = {
		locum: [fees.locumCents, ...(travel ? [travel.locumCents] : []), ...toLocum],
		owner: [fees.ownerCents, ...(travel ? [travel.ownerCents] : []), ...toLocum.map((c) => -c)],
	};
	steps.push({
		key: "result",
		lines: [
			// With the fees alone, the two lines above already are each party's total.
			...(steps.length > 1
				? [
						t("locum", { sum: sumOf(parts.locum), amount: money(total.locumCents) }),
						t("owner", { sum: sumOf(parts.owner), amount: money(total.ownerCents) }),
					]
				: []),
			t("check", {
				sum: sumOf([total.locumCents, total.ownerCents]),
				total: money(total.totalCents),
			}),
		],
	});

	const amount = (cents: number) => (
		<span className="type-title text-ink tabular">{money(cents)}</span>
	);
	return (
		<div className="flex flex-col gap-6">
			<FactList missing={(labels) => labels}>
				<Fact label={t("locumKeeps")} value={amount(total.locumCents)} />
				<Fact label={t("ownerKeeps")} value={amount(total.ownerCents)} />
			</FactList>
			{total.locumCents < 0 || total.ownerCents < 0 ? (
				<p className="max-w-[65ch] text-body text-ink">{t("owes")}</p>
			) : null}
			<div className="flex flex-col gap-4">
				<h3 className="type-subtitle text-ink">{t("detail")}</h3>
				<dl className="flex max-w-[65ch] flex-col gap-4">
					{steps.map((step) => (
						<div key={step.key} className="flex flex-col gap-1">
							<dt className="text-body font-semibold text-ink">{t(step.key)}</dt>
							{step.lines.map((line) => (
								<dd key={line} className="text-body text-ink tabular">
									{line}
								</dd>
							))}
						</div>
					))}
				</dl>
			</div>
		</div>
	);
}
