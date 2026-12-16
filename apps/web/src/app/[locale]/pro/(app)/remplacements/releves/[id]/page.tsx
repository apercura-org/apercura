import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { StatementView } from "~/components/pro/locum/statement-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/releves/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.statements.page" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The statement on the side the person is on: as the locum, or for a practice of theirs. */
async function statementOf(userId: string, statementId: string) {
	const mine = await caller.locum.statements.mine.get({ statementId }).catch(() => null);
	if (mine) return { statement: mine, organizationId: null, canEngage: true };
	for (const { organizationId, role } of (await getProContext(userId)).practices) {
		const statement = await caller.locum.statements.practice
			.get({ organizationId, statementId })
			.catch(() => null);
		if (statement) return { statement, organizationId, canEngage: role !== "assistant" };
	}
	return null;
}

async function StatementPageContent({ locale, id }: { locale: Locale; id: string }) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const found = await statementOf(access.session.user.id, id);
	if (!found) notFound();
	const t = await getTranslations({ locale, namespace: "Locum.statements.page" });
	const format = await getFormatter({ locale });
	const { engagement, startsOn, endsOn } = found.statement;
	const day = (date: string) =>
		format.dateTime(new Date(`${date}T12:00:00Z`), { timeZone: "UTC", dateStyle: "long" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={
				startsOn === endsOn
					? t("titleDay", { date: day(startsOn) })
					: t("titlePeriod", { from: day(startsOn), to: day(endsOn) })
			}
			lead={t("lead", { locum: engagement.locumName, replaced: engagement.replacedName })}
		>
			<StatementView
				initial={found.statement}
				organizationId={found.organizationId}
				labels={await locumLabels(locale)}
				canEngage={found.canEngage}
			/>
		</ProShell>
	);
}

export default async function StatementPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<StatementPageContent locale={locale} id={id} />
		</Suspense>
	);
}
