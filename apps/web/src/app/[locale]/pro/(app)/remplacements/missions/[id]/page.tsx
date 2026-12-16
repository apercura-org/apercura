import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { BeforeYouStart } from "~/components/pro/locum/before-you-start";
import { LocumMission } from "~/components/pro/locum/locum-mission";
import { PracticeMission } from "~/components/pro/locum/practice-mission";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { type LocumLabels, locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/missions/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.missionPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The practice's own title, or what is replaced and where. */
async function missionTitle(
	locale: Locale,
	labels: LocumLabels,
	mission: { title: string | null; listingSlug: string; site: { town: string | null } | null },
) {
	if (mission.title) return mission.title;
	const t = await getTranslations({ locale, namespace: "Locum.common" });
	const occupation = labels[mission.listingSlug] ?? mission.listingSlug;
	const town = mission.site?.town;
	return town ? t("generatedTitle", { occupation, town }) : occupation;
}

async function Mission({
	locale,
	id,
	searchParams,
}: {
	locale: Locale;
	id: string;
	searchParams: Props["searchParams"];
}) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const t = await getTranslations({ locale, namespace: "Locum.missionPage" });
	const labels = await locumLabels(locale);
	const shell = { locale, messages: PRO_MESSAGES.locum, current: PRO_ROUTES.locum };

	// The practice's own mission first: nobody applies to their own practice.
	for (const { organizationId, role } of (await getProContext(access.session.user.id)).practices) {
		const mission = await caller.locum.missions
			.get({ organizationId, missionId: id })
			.catch(() => null);
		if (!mission) continue;
		const form = await caller.locum.missions.form({ organizationId }).catch(() => null);
		return (
			<ProShell
				{...shell}
				title={await missionTitle(locale, labels, mission)}
				lead={t("practiceLead")}
			>
				<PracticeMission
					organizationId={organizationId}
					initial={mission}
					form={form}
					replacedName={form?.practitioner.name ?? null}
					labels={labels}
					canEngage={role !== "assistant"}
					notPublished={(await searchParams).brouillon === "1"}
				>
					<BeforeYouStart locale={locale} professionCode={mission.professionCode} />
				</PracticeMission>
			</ProShell>
		);
	}

	const found = await caller.locum.search.get({ missionId: id }).catch((error: unknown) => {
		if (error instanceof Error && error.message === "PROFILE_REQUIRED") return "profile" as const;
		return null;
	});
	if (!found) notFound();
	if (found === "profile") {
		return (
			<ProShell {...shell} title={t("metaTitle")}>
				<EmptyState
					title={t("profileRequired.title")}
					description={t("profileRequired.body")}
					action={
						<Link href={PRO_ROUTES.locumProfile} className={buttonClass("stamp")}>
							{t("profileRequired.action")}
						</Link>
					}
				/>
			</ProShell>
		);
	}
	return (
		<ProShell {...shell} title={await missionTitle(locale, labels, found)} lead={t("locumLead")}>
			<LocumMission initial={found} labels={labels}>
				<BeforeYouStart
					locale={locale}
					professionCode={found.professionCode}
					student={found.licenceUntil !== null}
				/>
			</LocumMission>
		</ProShell>
	);
}

export default async function MissionPage({ params, searchParams }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Mission locale={locale} id={id} searchParams={searchParams} />
		</Suspense>
	);
}
