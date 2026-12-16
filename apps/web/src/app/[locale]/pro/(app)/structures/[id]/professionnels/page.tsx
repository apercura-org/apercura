import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructurePage } from "~/components/pro/structures/structure-page";
import { StructureProfessionals } from "~/components/pro/structures/structure-professionals";
import type { Locale } from "~/i18n/routing";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/professionnels">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Structures" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Professionals({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "Structures" });
	const labels = await getTaxonomyLabels(locale);
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="professionals"
			lead={t("professionals.lead")}
			messages={PRO_MESSAGES.structures}
		>
			{async () => (
				<StructureProfessionals
					organizationId={id}
					professionals={(await caller.structures.professionals({ organizationId: id })).map(
						(item) => ({
							id: item.id,
							status: item.status,
							since: item.answeredAt ?? item.invitedAt,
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

export default async function StructureProfessionalsPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Professionals locale={locale} id={id} />
		</Suspense>
	);
}
