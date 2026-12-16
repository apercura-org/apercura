import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AccessLog } from "~/components/pro/agenda/access-log";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructurePage } from "~/components/pro/structures/structure-page";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/agendas/journal">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Agenda.log" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** Who read the patients of the agendas a structure runs, its practitioners included. */
async function Log({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "Agenda.log" });
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="agendas"
			lead={t("lead")}
			messages={PRO_MESSAGES.accessLog}
		>
			{() => <AccessLog organizationId={id} />}
		</StructurePage>
	);
}

export default async function StructureAccessLogPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Log locale={locale} id={id} />
		</Suspense>
	);
}
