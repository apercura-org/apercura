import { EmptyState, Notice } from "@apercura/ui";
import { getFormatter, getTranslations } from "next-intl/server";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { PRO_ROUTES } from "~/lib/pro-routes";
import type { ActiveAccess } from "~/server/locum/handover/active-access";
import { WeekView } from "./week-view";

/** The agenda of the practitioner the person replaces, and until when they may read it. */
export async function ReplacedAgenda({
	locale,
	access,
}: {
	locale: Locale;
	/** Null once the access is closed, or before it opens. */
	access: ActiveAccess | null;
}) {
	const t = await getTranslations({ locale, namespace: "LocumHandover.agenda" });
	const format = await getFormatter({ locale });
	const day = (at: number, timeZone: string) =>
		format.dateTime(at, { timeZone, day: "numeric", month: "long", year: "numeric" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.agenda}
			current={PRO_ROUTES.agenda}
			title={access ? t("title", { name: access.replacedName }) : t("closedTitle")}
		>
			{access ? (
				<div className="flex flex-col gap-8">
					<Notice tone="info" role="none">
						{t("notice", {
							name: access.replacedName,
							from: day(access.from.getTime(), access.timeZone),
							// It closes at midnight: said as the last day it is open.
							until: day(access.until.getTime() - 1, access.timeZone),
						})}
					</Notice>
					<WeekView organizationId={access.organizationId} isOwner={false} />
				</div>
			) : (
				<EmptyState
					title={t("closedHeading")}
					description={t("closedBody")}
					action={
						<Link href={PRO_ROUTES.locum} className="link inline-flex min-h-11 items-center">
							{t("replacements")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

/** The agendas opened to the person for a replacement, above their own. */
export async function OpenReplacements({
	locale,
	accesses,
}: {
	locale: Locale;
	accesses: readonly ActiveAccess[];
}) {
	if (accesses.length === 0) return null;
	const t = await getTranslations({ locale, namespace: "LocumHandover.agenda" });
	return (
		<ul aria-label={t("listLabel")} className="flex flex-col gap-1">
			{accesses.map((access) => (
				<li key={access.engagementIds[0]}>
					<Link
						href={{
							pathname: PRO_ROUTES.agenda,
							query: { remplacement: access.engagementIds[0] },
						}}
						className="link inline-flex min-h-11 items-center text-body font-semibold"
					>
						{t("open", { name: access.replacedName })}
					</Link>
				</li>
			))}
		</ul>
	);
}
