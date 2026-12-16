import { EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { TeamManager } from "~/components/pro/team-manager";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { locumPractice } from "~/server/locum/practice";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/equipe">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Team" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Team({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Team" });
	const { practice } = await getProContext(access.session.user.id);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.team}
			current={PRO_ROUTES.team}
			title={t("title")}
			lead={t("lead")}
		>
			{!practice ? (
				<NoPractice locale={locale} />
			) : practice.isOwner ? (
				<TeamManager
					organizationId={practice.organizationId}
					userId={access.session.user.id}
					replacements={locumPractice([practice]) !== undefined}
				/>
			) : (
				<EmptyState title={t("ownerOnly.title")} description={t("ownerOnly.body")} />
			)}
		</ProShell>
	);
}

export default async function TeamPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Team locale={locale} />
		</Suspense>
	);
}
