import { LOCUM_PROFESSIONS } from "@apercura/core/locum";
import { FR_PROFESSIONS } from "@apercura/core/taxonomy";
import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { OpeningsTabs } from "~/components/pro/openings/openings-tabs";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getDb } from "~/server/db";
import { pageStanding } from "~/server/locum/eligibility";
import { openingsEnabled } from "~/server/openings/config";
import { openingsPractice } from "~/server/openings/practice";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/collaborations">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Openings.hub" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Hub({ locale }: { locale: Locale }) {
	if (!openingsEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const userId = access.session.user.id;
	const t = await getTranslations({ locale, namespace: "Openings.hub" });
	const practice = openingsPractice((await getProContext(userId)).practices);
	const labels = await locumLabels(locale);
	const standing = await pageStanding(getDb(), userId);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.openings}
			current={PRO_ROUTES.openings}
			title={t("title")}
			lead={t("lead")}
		>
			{!standing && !practice ? (
				<EmptyState
					title={t("notEligible.title")}
					description={t("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
							{t("notEligible.action")}
						</Link>
					}
				/>
			) : (
				<>
					{practice ? (
						<div>
							<Link href={PRO_ROUTES.openingsNew} className={buttonClass("stamp")}>
								{t("publish")}
							</Link>
						</div>
					) : null}
					<OpeningsTabs
						labels={labels}
						professions={LOCUM_PROFESSIONS.map((code) => ({
							code,
							label: labels[FR_PROFESSIONS[code]?.slug ?? ""] ?? code,
						}))}
						professionCode={standing?.professionCode ?? null}
						organizationId={practice?.organizationId ?? null}
					/>
				</>
			)}
		</ProShell>
	);
}

export default async function OpeningsPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Hub locale={locale} />
		</Suspense>
	);
}
