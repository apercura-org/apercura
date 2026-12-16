import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { BeforeYouStart } from "~/components/pro/locum/before-you-start";
import { NewMissionForm } from "~/components/pro/locum/mission-form";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { locumPractice } from "~/server/locum/practice";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/missions/nouvelle">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.newMission" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The mission to copy (`?from=`), without the days already past. */
async function copyOf(organizationId: string, from: unknown) {
	const id = z.uuid().safeParse(from);
	if (!id.success) return null;
	const mission = await caller.locum.missions
		.get({ organizationId, missionId: id.data })
		.catch(() => null);
	if (!mission) return null;
	const today = new Date().toISOString().slice(0, 10);
	return { ...mission, days: mission.days.filter((day) => day.date >= today) };
}

async function NewMission({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const { practices } = await getProContext(access.session.user.id);
	const practice = locumPractice(practices);
	if (!practice) notFound();
	const { organizationId } = practice;
	const t = await getTranslations({ locale, namespace: "Locum.newMission" });
	const tHub = await getTranslations({ locale, namespace: "Locum.hub" });
	const form = await caller.locum.missions.form({ organizationId }).catch(() => null);
	const copy = await copyOf(organizationId, (await searchParams).from);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={form ? t("lead") : undefined}
		>
			{form ? (
				<>
					<NewMissionForm
						key={copy?.id}
						organizationId={organizationId}
						form={form}
						labels={await locumLabels(locale)}
						initial={copy}
					/>
					<BeforeYouStart locale={locale} professionCode={form.practitioner.professionCode} />
				</>
			) : (
				<EmptyState
					title={tHub("notEligible.title")}
					description={tHub("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.locum} className={buttonClass("ink")}>
							{t("back")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function NewMissionPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<NewMission locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
