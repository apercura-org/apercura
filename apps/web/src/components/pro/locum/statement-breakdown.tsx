"use client";

import type { LocumParty, Settlement, StatementTerms } from "@apercura/core/locum";
import { Fact, FactList, Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useAmounts } from "./statement-shared";

/** Who owes whom how much, then every step that leads to it. */
export function StatementBreakdown({
	settlement,
	terms,
	agreed,
	names,
}: {
	/** Null while the share is not known: there is nothing to work out yet. */
	settlement: Settlement | null;
	terms: StatementTerms;
	/** The rate the replacement was agreed at. */
	agreed: Pick<StatementTerms, "locumShareBps" | "dailyMinimumCents">;
	names: Record<LocumParty, string>;
}) {
	const t = useTranslations("Locum.statements.breakdown");
	const tStatements = useTranslations("Locum.statements");
	const { money, percent } = useAmounts();
	if (!settlement) return null;
	const { fees, travel, topUpCents, total, due } = settlement;
	const changed = [
		agreed.locumShareBps !== terms.locumShareBps
			? agreed.locumShareBps === null
				? t("agreedNoShare")
				: t("agreedShare", { share: percent(agreed.locumShareBps) })
			: null,
		agreed.dailyMinimumCents !== terms.dailyMinimumCents
			? agreed.dailyMinimumCents === null
				? t("agreedNoMinimum")
				: t("agreedMinimum", { amount: money(agreed.dailyMinimumCents) })
			: null,
	].filter((line) => line !== null);
	return (
		<section aria-labelledby="statement-result" className="flex flex-col gap-4">
			<h2 id="statement-result" className="type-title text-ink">
				{t("heading")}
			</h2>
			<p className="max-w-[65ch] text-body font-semibold text-ink">
				{due
					? tStatements("due", {
							from: names[due.from],
							to: names[due.to],
							amount: money(due.cents),
						})
					: tStatements("nothingDue")}
			</p>
			<FactList missing={(labels) => labels}>
				<Fact label={t("fees")} value={<Amount>{money(fees.totalCents)}</Amount>} />
				{terms.locumShareBps === null ? null : (
					<Fact
						label={t("feesShare", { share: percent(terms.locumShareBps) })}
						value={<Amount>{money(fees.locumCents)}</Amount>}
					/>
				)}
				{travel ? (
					<>
						<Fact label={t("travel")} value={<Amount>{money(travel.totalCents)}</Amount>} />
						<Fact
							label={t("travelShare", { share: percent(terms.travelShareBps ?? 0) })}
							value={<Amount>{money(travel.locumCents)}</Amount>}
						/>
					</>
				) : null}
				{terms.dailyMinimumCents === null ? null : (
					<Fact
						label={t("topUp", { amount: money(terms.dailyMinimumCents) })}
						value={<Amount>{money(topUpCents)}</Amount>}
					/>
				)}
				<Fact
					label={t("total", { name: names.locum })}
					value={<Amount>{money(total.locumCents)}</Amount>}
				/>
				<Fact
					label={t("total", { name: names.practice })}
					value={<Amount>{money(total.ownerCents)}</Amount>}
				/>
			</FactList>
			{changed.length > 0 ? (
				<Notice role="none" title={t("changed")}>
					<ul>
						{changed.map((line) => (
							<li key={line}>{line}</li>
						))}
					</ul>
				</Notice>
			) : null}
		</section>
	);
}

function Amount({ children }: { children: string }) {
	return <span className="tabular">{children}</span>;
}
