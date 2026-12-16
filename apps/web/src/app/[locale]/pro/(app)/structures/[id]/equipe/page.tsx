import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructurePage } from "~/components/pro/structures/structure-page";
import { TeamManager } from "~/components/pro/team-manager";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { structureAgendasEnabled } from "~/server/structures/agendas/config";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/equipe">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Team" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Team({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "Team" });
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="team"
			lead={t("structure.lead")}
			messages={PRO_MESSAGES.team}
		>
			{(_structure, userId) => (
				<TeamManager
					organizationId={id}
					userId={userId}
					kind="structure"
					agendas={structureAgendasEnabled()}
					replacements={false}
				/>
			)}
		</StructurePage>
	);
}

export default async function StructureTeamPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Team locale={locale} id={id} />
		</Suspense>
	);
}
