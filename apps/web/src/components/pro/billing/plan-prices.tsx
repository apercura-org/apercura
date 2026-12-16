import { type UsageRate, usageCents } from "@apercura/core/billing";
import { getFormatter, getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import type { CatalogPrice } from "~/server/billing/catalog";

/** Amounts of a unit may be fractions of a cent: they are printed as they are charged. */
const UNIT_MONEY = { style: "currency", currency: "EUR", maximumFractionDigits: 4 } as const;
const MONEY = { style: "currency", currency: "EUR" } as const;

/** What a plan costs, read from Stripe: its fixed part, then each kind of usage, step by step. */
export async function PlanPrices({
	locale,
	prices,
}: {
	locale: Locale;
	prices: readonly CatalogPrice[];
}) {
	const t = await getTranslations({ locale, namespace: "Billing.prices" });
	const format = await getFormatter({ locale });
	const taxed = (text: string, tax: CatalogPrice["tax"]) =>
		tax === null ? text : t(`tax.${tax}`, { text });
	const steps = (rate: UsageRate) => {
		let from = 1;
		return rate.tiers.map((tier) => {
			const first = from;
			from = (tier.upTo ?? 0) + 1;
			const unit = Number(tier.unitAmount);
			const flat = Number(tier.flatAmount);
			const price =
				unit === 0 && flat === 0
					? t("included")
					: [
							...(unit > 0 ? [t("each", { amount: format.number(unit / 100, UNIT_MONEY) })] : []),
							...(flat > 0 ? [t("flat", { amount: format.number(flat / 100, UNIT_MONEY) })] : []),
						].join(" + ");
			const range =
				rate.tiers.length === 1
					? null
					: tier.upTo === null
						? t("beyond", { count: first - 1 })
						: t("range", { from: first, to: tier.upTo });
			return { first, text: range === null ? price : t("step", { range, price }) };
		});
	};
	return (
		<ul className="flex flex-col gap-2 text-body text-ink">
			{prices.map((price) =>
				price.kind === null ? (
					<li key={price.id} className="tabular">
						{taxed(
							t(`every.${price.interval}`, {
								amount: format.number(usageCents(price.rate, 1) / 100, MONEY),
								count: price.intervalCount,
							}),
							price.tax,
						)}
					</li>
				) : (
					<li key={price.id} className="flex flex-col gap-1">
						<span>{taxed(t(`usage.${price.kind}`), price.tax)}</span>
						<ul className="flex flex-col gap-1 ps-4 text-ink-muted">
							{steps(price.rate).map((step) => (
								<li key={step.first} className="tabular">
									{step.text}
								</li>
							))}
						</ul>
						{price.rate.mode === "volume" && price.rate.tiers.length > 1 ? (
							<p className="max-w-[60ch] text-meta text-ink-muted">{t("volume")}</p>
						) : null}
					</li>
				),
			)}
		</ul>
	);
}
