import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageSection } from "~/components/page-frame";
import { AvailabilityCalendar } from "~/components/pro/locum/availability-calendar";
import { AvailabilityPeriod } from "~/components/pro/locum/availability-period";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { availabilityWindow } from "~/server/locum/availability";
import { locumEnabled } from "~/server/locum/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/disponibilites">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.availabilityPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Availability({ locale }: { locale: Locale }) {
	if (!locumEnabled()) notFound();
	await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.availabilityPage" });
	const tDays = await getTranslations({ locale, namespace: "Locum.availability" });
	const tHub = await getTranslations({ locale, namespace: "Locum.hub" });
	const tBack = await getTranslations({ locale, namespace: "Locum.profilePage" });
	const { standing, profile } = await caller.locum.profile.get();
	const bounds = { ...availabilityWindow(Date.now()), labels: await locumLabels(locale) };
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={standing && profile?.active ? t("lead") : undefined}
		>
			{standing && profile?.active ? (
				<>
					<PageSection id="locum-month" title={tDays("monthHeading")}>
						<AvailabilityCalendar {...bounds} />
					</PageSection>
					<PageSection id="locum-period" title={tDays("periodHeading")}>
						<AvailabilityPeriod {...bounds} />
					</PageSection>
				</>
			) : standing ? (
				<EmptyState
					title={t("noProfile")}
					action={
						<Link href={PRO_ROUTES.locumProfile} className={buttonClass("stamp")}>
							{tHub("locum.activate")}
						</Link>
					}
				/>
			) : (
				<EmptyState
					title={tHub("notEligible.title")}
					description={tHub("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
							{tHub("notEligible.action")}
						</Link>
					}
				/>
			)}
			{profile?.active ? (
				<p>
					<Link href={PRO_ROUTES.locum} className={`link ${standaloneLink}`}>
						{tBack("back")}
					</Link>
				</p>
			) : null}
		</ProShell>
	);
}

export default async function AvailabilityPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Availability locale={locale} />
		</Suspense>
	);
}
