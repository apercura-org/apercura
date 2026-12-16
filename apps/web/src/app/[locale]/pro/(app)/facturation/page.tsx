import { EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { BillingPanel, type ComingBack } from "~/components/pro/billing/billing-panel";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { billingOffered } from "~/server/billing/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/facturation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Billing" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The practice's billing; read again from Stripe first when it comes back from there. */
async function overviewOf(organizationId: string, comingBack: ComingBack) {
	if (comingBack) {
		// Stripe's event says the same a moment later: a failure here costs nothing.
		await caller.billing.refresh({ organizationId }).catch(() => undefined);
	}
	return caller.billing.overview({ organizationId });
}

async function Billing({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!billingOffered(locale)) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Billing" });
	const { practice } = await getProContext(access.session.user.id);
	const { retour } = await searchParams;
	const comingBack = retour === "abonnement" || retour === "portail" ? retour : null;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.billing}
			current={PRO_ROUTES.billing}
			title={t("title")}
			lead={t("lead")}
		>
			{!practice ? (
				<NoPractice locale={locale} />
			) : practice.isOwner ? (
				<BillingPanel
					locale={locale}
					organizationId={practice.organizationId}
					overview={await overviewOf(practice.organizationId, comingBack)}
					comingBack={comingBack}
				/>
			) : (
				<EmptyState title={t("ownerOnly.title")} description={t("ownerOnly.body")} />
			)}
		</ProShell>
	);
}

export default async function BillingPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Billing locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
