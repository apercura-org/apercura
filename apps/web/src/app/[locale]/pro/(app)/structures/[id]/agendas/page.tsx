import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructureAgendas } from "~/components/pro/structures/structure-agendas";
import { StructurePage } from "~/components/pro/structures/structure-page";
import type { Locale } from "~/i18n/routing";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/agendas">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "StructureAgendas" });
	return { title: t("host.metaTitle"), robots: NO_INDEX };
}

async function Agendas({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "StructureAgendas" });
	const labels = await getTaxonomyLabels(locale);
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="agendas"
			lead={t("host.lead")}
			messages={PRO_MESSAGES.structureAgendas}
		>
			{async () => (
				<StructureAgendas
					organizationId={id}
					agendas={(await caller.structureAgendas.ofStructure({ organizationId: id })).map(
						(item) => ({
							id: item.id,
							status: item.status,
							requestedBy: item.requestedBy,
							requestedAt: item.requestedAt,
							endedAt: item.endedAt,
							calendarId: item.calendarId,
							calendarStatus: item.calendarStatus,
							upcoming: item.upcoming,
							name: labels.personName(item),
							occupation: labels.occupation(item.listingSlug, genderOf(item.civilityCode)),
							slug: item.slug,
						}),
					)}
				/>
			)}
		</StructurePage>
	);
}

export default async function StructureAgendasPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Agendas locale={locale} id={id} />
		</Suspense>
	);
}
