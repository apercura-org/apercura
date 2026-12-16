import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { RoundView } from "~/components/pro/agenda/round/round-view";
import { WeekView } from "~/components/pro/agenda/week-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructureDay } from "~/components/pro/structures/structure-day";
import { StructurePage } from "~/components/pro/structures/structure-page";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { homeRoundsEnabled } from "~/server/booking/config";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]/agenda">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "StructureAgendas" });
	return { title: t("agenda.metaTitle"), robots: NO_INDEX };
}

/**
 * The agendas a structure runs, for its whole team: the day across all of them, or for one
 * professional (`?calendrier=`) their week, or their round of home visits (`&vue=tournee`). The
 * day links to both.
 */
async function Agenda({
	locale,
	id,
	searchParams,
}: {
	locale: Locale;
	id: string;
	searchParams: Props["searchParams"];
}) {
	const t = await getTranslations({ locale, namespace: "StructureAgendas" });
	const tRounds = await getTranslations({ locale, namespace: "HomeRounds.page" });
	const { calendrier, jour, vue } = await searchParams;
	const homeRounds = homeRoundsEnabled();
	const isRound = homeRounds && vue === "tournee";
	const View = isRound ? RoundView : WeekView;
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="agenda"
			lead={isRound ? tRounds("lead") : t("agenda.lead")}
			messages={PRO_MESSAGES.structureAgenda}
		>
			{(structure) =>
				typeof calendrier === "string" ? (
					<div className="flex flex-col gap-6">
						<p>
							<Link
								href={{ pathname: "/pro/structures/[id]/agenda", params: { id } }}
								className="link inline-flex min-h-11 items-center"
							>
								{t("agenda.backToDay")}
							</Link>
						</p>
						<View
							organizationId={id}
							// The practice's own links (settings, access log) are not the structure's.
							isOwner={false}
							byProfessional
							initialDay={typeof jour === "string" ? jour : undefined}
							initialCalendarId={calendrier}
						/>
					</div>
				) : (
					<StructureDay organizationId={id} isOwner={structure.isOwner} homeRounds={homeRounds} />
				)
			}
		</StructurePage>
	);
}

export default async function StructureAgendaPage({ params, searchParams }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Agenda locale={locale} id={id} searchParams={searchParams} />
		</Suspense>
	);
}
