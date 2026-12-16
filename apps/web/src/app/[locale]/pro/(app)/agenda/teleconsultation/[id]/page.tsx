import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StaffCall } from "~/components/pro/teleconsultation/staff-call";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getDb } from "~/server/db";
import { activeAgendaAccess } from "~/server/locum/handover/active-access";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/agenda/teleconsultation/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Teleconsultation.staff" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/**
 * Whose agenda the appointment is in: a practice of the person's own, one they replace in, or the
 * structure that runs their agenda.
 */
async function practiceOf(userId: string, appointmentId: string): Promise<string | null> {
	const [{ practices, structures, hostedAgendas }, accesses] = await Promise.all([
		getProContext(userId),
		activeAgendaAccess(getDb(), { userId, nowMs: Date.now() }),
	]);
	const candidates = new Set(
		[...practices, ...accesses, ...hostedAgendas, ...structures].map(
			({ organizationId }) => organizationId,
		),
	);
	for (const organizationId of candidates) {
		const found = await caller.teleconsultation
			.state({ organizationId, appointmentId })
			.catch(() => null);
		if (found) return organizationId;
	}
	return null;
}

async function Call({ locale, id }: { locale: Locale; id: string }) {
	const access = await requireProAccess(locale, ["ready"]);
	const organizationId = z.uuid().safeParse(id).success
		? await practiceOf(access.session.user.id, id)
		: null;
	if (!organizationId) notFound();
	const t = await getTranslations({ locale, namespace: "Teleconsultation.staff" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.videoCall}
			current={PRO_ROUTES.agenda}
			title={t("title")}
			lead={t("lead")}
		>
			<StaffCall organizationId={organizationId} appointmentId={id} />
		</ProShell>
	);
}

export default async function StaffCallPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Call locale={locale} id={id} />
		</Suspense>
	);
}
