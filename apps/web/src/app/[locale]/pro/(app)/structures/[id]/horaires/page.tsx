import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { ScheduleEditor } from "~/components/pro/schedule/schedule-editor";
import { StructurePage } from "~/components/pro/structures/structure-page";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/horaires">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ScheduleEditor" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Schedule({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "Structures" });
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="schedule"
			lead={t("scheduleLead")}
			messages={PRO_MESSAGES.schedule}
		>
			{async () => (
				<div className="flex max-w-[52rem] flex-col gap-10">
					<ScheduleEditor
						organizationId={id}
						data={await caller.schedule.get({ organizationId: id })}
					/>
				</div>
			)}
		</StructurePage>
	);
}

export default async function StructureSchedulePage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Schedule locale={locale} id={id} />
		</Suspense>
	);
}
