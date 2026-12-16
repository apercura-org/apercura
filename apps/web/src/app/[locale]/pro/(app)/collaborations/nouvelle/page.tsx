import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NewOpeningForm } from "~/components/pro/openings/opening-form";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { openingsEnabled } from "~/server/openings/config";
import { openingsPractice } from "~/server/openings/practice";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/collaborations/nouvelle">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Openings.newOpening" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function NewOpening({ locale }: { locale: Locale }) {
	if (!openingsEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const practice = openingsPractice((await getProContext(access.session.user.id)).practices);
	if (!practice) notFound();
	const { organizationId } = practice;
	const t = await getTranslations({ locale, namespace: "Openings.newOpening" });
	const tHub = await getTranslations({ locale, namespace: "Openings.hub" });
	const form = await caller.openings.ofPractice.form({ organizationId }).catch(() => null);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.openings}
			current={PRO_ROUTES.openings}
			title={t("title")}
			lead={form ? t("lead") : undefined}
		>
			{form ? (
				<NewOpeningForm
					organizationId={organizationId}
					form={form}
					labels={await locumLabels(locale)}
				/>
			) : (
				<EmptyState
					title={tHub("notEligible.title")}
					description={tHub("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.openings} className={buttonClass("ink")}>
							{t("back")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function NewOpeningPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<NewOpening locale={locale} />
		</Suspense>
	);
}
