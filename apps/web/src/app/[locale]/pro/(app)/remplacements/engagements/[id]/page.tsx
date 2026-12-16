import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { BeforeYouStart } from "~/components/pro/locum/before-you-start";
import { ContractLink } from "~/components/pro/locum/contract-link";
import { EngagementView } from "~/components/pro/locum/engagement-view";
import { StatementSection } from "~/components/pro/locum/statement-section";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { contractsEnabled, locumEnabled } from "~/server/locum/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/engagements/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.engagementPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The engagement on the side the person is on: as the locum, or for a practice of theirs. */
async function engagementOf(userId: string, engagementId: string) {
	const mine = await caller.locum.engagements.get({ engagementId }).catch(() => null);
	if (mine) return { engagement: mine, organizationId: null, canEngage: true };
	for (const { organizationId, role } of (await getProContext(userId)).practices) {
		const engagement = await caller.locum.engagements
			.getForPractice({ organizationId, engagementId })
			.catch(() => null);
		if (engagement) return { engagement, organizationId, canEngage: role !== "assistant" };
	}
	return null;
}

async function Engagement({ locale, id }: { locale: Locale; id: string }) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const found = await engagementOf(access.session.user.id, id);
	if (!found) notFound();
	const t = await getTranslations({ locale, namespace: "Locum.engagementPage" });
	const { engagement, organizationId, canEngage } = found;
	const labels = await locumLabels(locale);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={
				engagement.side === "practice"
					? t("practiceTitle", { name: engagement.locumName })
					: t("locumTitle", { name: engagement.replacedName })
			}
			lead={engagement.side === "practice" ? t("practiceLead") : t("locumLead")}
		>
			<EngagementView
				initial={engagement}
				organizationId={organizationId}
				labels={labels}
				canEngage={canEngage}
			>
				{contractsEnabled() ? <ContractLink locale={locale} engagementId={engagement.id} /> : null}
				<StatementSection
					engagementId={engagement.id}
					organizationId={organizationId}
					names={{ locum: engagement.locumName, practice: engagement.replacedName }}
					labels={labels}
					canEngage={canEngage}
				/>
				<BeforeYouStart
					locale={locale}
					professionCode={engagement.professionCode}
					student={engagement.student !== null}
				/>
			</EngagementView>
		</ProShell>
	);
}

export default async function EngagementPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Engagement locale={locale} id={id} />
		</Suspense>
	);
}
