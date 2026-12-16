import { Fact, FactList, Notice } from "@apercura/ui";
import { getFormatter, getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { rhythm } from "~/lib/rhythm";
import type { BillingOverview, PlanOffer } from "~/server/billing/service";
import { EditorSection } from "../editor/editor-section";
import { CapForm } from "./cap-form";
import { PlanPrices } from "./plan-prices";
import { StripeButton } from "./stripe-button";

const MONEY = { style: "currency", currency: "EUR" } as const;
const DAY = { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" } as const;
const FREE = ["page", "search", "booking", "reminders", "agenda", "data"] as const;

/** What was asked of Stripe's page the practice comes back from. */
export type ComingBack = "abonnement" | "portail" | null;

/**
 * `/pro/facturation`: the plan, the usage of the period, the spending cap and what stays free. Cards
 * and invoices are on Stripe's pages, one button away.
 */
export async function BillingPanel({
	locale,
	organizationId,
	overview,
	comingBack,
}: {
	locale: Locale;
	organizationId: string;
	overview: BillingOverview;
	comingBack: ComingBack;
}) {
	const t = await getTranslations({ locale, namespace: "Billing" });
	const { subscription, offers, capCents, hasPortal, isSoldHere } = overview;
	const canUse = subscription?.isServing || (offers !== null && offers.length > 0);
	return (
		<div className={rhythm.sections}>
			{comingBack === "abonnement" ? (
				<Notice tone={subscription?.isServing ? "success" : "info"} role="none">
					{subscription?.isServing ? t("back.active") : t("back.waiting")}
				</Notice>
			) : null}
			{subscription ? (
				<CurrentPlan locale={locale} subscription={subscription} capCents={capCents} />
			) : null}
			{subscription === null ? (
				<EditorSection id="billing-offers" title={t("offers.title")} lead={t("offers.lead")}>
					{!isSoldHere ? (
						<p className="max-w-[65ch] text-body text-ink">{t("offers.elsewhere")}</p>
					) : offers === null ? (
						<Notice tone="error" role="none">
							{t("offers.unavailable")}
						</Notice>
					) : offers.length === 0 ? (
						<p className="max-w-[65ch] text-body text-ink">{t("offers.none")}</p>
					) : (
						<Offers locale={locale} organizationId={organizationId} offers={offers} />
					)}
				</EditorSection>
			) : null}
			{canUse ? (
				<EditorSection id="billing-cap" title={t("cap.title")} lead={t("cap.lead")}>
					<CapForm organizationId={organizationId} capCents={capCents} />
				</EditorSection>
			) : null}
			{hasPortal ? (
				<EditorSection id="billing-portal" title={t("portal.title")} lead={t("portal.lead")}>
					<StripeButton organizationId={organizationId} label={t("portal.open")} />
				</EditorSection>
			) : null}
			<EditorSection id="billing-free" title={t("free.title")} lead={t("free.lead")}>
				<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-5 text-body text-ink">
					{FREE.map((item) => (
						<li key={item}>{t(`free.items.${item}`)}</li>
					))}
				</ul>
				<p className="max-w-[65ch] text-body text-ink">{t("free.ranking")}</p>
			</EditorSection>
		</div>
	);
}

async function Offers({
	locale,
	organizationId,
	offers,
}: {
	locale: Locale;
	organizationId: string;
	offers: PlanOffer[];
}) {
	const t = await getTranslations({ locale, namespace: "Billing" });
	return (
		<ul className={rhythm.blocks}>
			{offers.map((offer) => (
				<li key={offer.key} className="flex flex-col gap-4">
					<h3 id={`plan-${offer.key}`} className="type-subtitle text-ink">
						{offer.name}
					</h3>
					<p className="max-w-[65ch] text-body text-ink">
						{offer.features.map((feature) => t(`features.${feature}`)).join(" ")}
					</p>
					<PlanPrices locale={locale} prices={offer.prices} />
					<StripeButton
						organizationId={organizationId}
						planKey={offer.key}
						label={t("offers.subscribe")}
						describedBy={`plan-${offer.key}`}
					/>
				</li>
			))}
		</ul>
	);
}

async function CurrentPlan({
	locale,
	subscription,
	capCents,
}: {
	locale: Locale;
	subscription: NonNullable<BillingOverview["subscription"]>;
	capCents: number | null;
}) {
	const t = await getTranslations({ locale, namespace: "Billing" });
	const format = await getFormatter({ locale });
	const { offer, status, isServing, cancelAt, period, usage } = subscription;
	const money = (cents: number) => format.number(cents / 100, MONEY);
	const isStopped = usage.some((line) => line.isStopped);
	return (
		<>
			<EditorSection id="billing-plan" title={t("plan.title")}>
				{!isServing ? (
					<Notice tone="error" role="none" title={t("plan.halted.title")}>
						{t("plan.halted.body")}
					</Notice>
				) : status === "past_due" ? (
					<Notice tone="error" role="none" title={t("plan.pastDue.title")}>
						{t("plan.pastDue.body")}
					</Notice>
				) : null}
				{offer ? (
					<>
						<h3 className="type-subtitle text-ink">{offer.name}</h3>
						<p className="max-w-[65ch] text-body text-ink">
							{offer.features.map((feature) => t(`features.${feature}`)).join(" ")}
						</p>
						<PlanPrices locale={locale} prices={offer.prices} />
					</>
				) : (
					<p className="max-w-[65ch] text-body text-ink">{t("plan.unread")}</p>
				)}
				{cancelAt ? (
					<p className="max-w-[65ch] text-body text-ink">
						{t("plan.ends", { date: format.dateTime(cancelAt, DAY) })}
					</p>
				) : isServing && period.end ? (
					<p className="max-w-[65ch] text-body text-ink-muted">
						{t("plan.renews", { date: format.dateTime(period.end, DAY) })}
					</p>
				) : null}
			</EditorSection>
			{isServing ? (
				<EditorSection
					id="billing-usage"
					title={t("usage.title")}
					lead={t("usage.since", { date: format.dateTime(period.start, DAY) })}
				>
					{isStopped ? (
						<Notice tone="error" role="none" title={t("usage.stopped.title")}>
							{t("usage.stopped.body")}
						</Notice>
					) : null}
					<FactList missing={(labels) => labels}>
						{usage.map((line) => (
							<Fact
								key={line.kind}
								label={t(`usage.kinds.${line.kind}.label`)}
								value={t("usage.line", {
									quantity: t(`usage.kinds.${line.kind}.count`, { count: line.quantity }),
									amount: money(line.cents),
								})}
							/>
						))}
						<Fact label={t("usage.total")} value={money(subscription.totalCents)} />
						<Fact
							label={t("usage.cap")}
							value={capCents === null ? t("usage.noCap") : money(capCents)}
						/>
					</FactList>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("usage.note")}</p>
				</EditorSection>
			) : null}
		</>
	);
}
