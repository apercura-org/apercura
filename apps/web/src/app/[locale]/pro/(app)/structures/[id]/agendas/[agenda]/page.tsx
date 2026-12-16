import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AgendaSettings } from "~/components/pro/agenda/agenda-settings";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructurePage } from "~/components/pro/structures/structure-page";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { billingEnabled } from "~/server/billing/config";
import { homeRoundsEnabled } from "~/server/booking/config";
import { smsEnabled } from "~/server/sms/config";
import { teleconsultationEnabled } from "~/server/teleconsultation/config";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/agendas/[agenda]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Agenda.settings" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** One agenda the structure runs: its reasons, its hours, and opening it to online booking. */
async function Settings({ locale, id, agenda }: { locale: Locale; id: string; agenda: string }) {
	const t = await getTranslations({ locale, namespace: "StructureAgendas" });
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="agendas"
			lead={t("settings.lead")}
			messages={PRO_MESSAGES.agendaSettings}
		>
			{() => (
				<div className="flex flex-col gap-6">
					<p>
						<Link
							href={{ pathname: "/pro/structures/[id]/agendas", params: { id } }}
							className="link inline-flex min-h-11 items-center"
						>
							{t("settings.back")}
						</Link>
					</p>
					{/* A practitioner's own external calendar is theirs, never the structure's. */}
					<AgendaSettings
						organizationId={id}
						calendarId={agenda}
						calendarSync={null}
						// A structure cannot subscribe: where they are paid for, none would leave.
						sms={smsEnabled() && !billingEnabled()}
						homeRounds={homeRoundsEnabled()}
						teleconsultation={teleconsultationEnabled()}
					/>
				</div>
			)}
		</StructurePage>
	);
}

export default async function StructureAgendaSettingsPage({ params }: Props) {
	const { locale: requested, id, agenda } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Settings locale={locale} id={id} agenda={agenda} />
		</Suspense>
	);
}
