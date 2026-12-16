import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { AccessNote } from "~/components/pro/agenda/agenda-shared";
import { MessageThread } from "~/components/pro/agenda/message-thread";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { patientMessagesOffered } from "~/server/booking/config";
import { threadOrganization } from "~/server/booking/patient-messages";
import { getDb } from "~/server/db";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/messages-patients/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "PatientMessages.page" });
	return { title: t("threadTitle"), robots: NO_INDEX };
}

async function Thread({ locale, id }: { locale: Locale; id: string }) {
	if (!patientMessagesOffered(locale)) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const { practice, structures, hostedAgendas } = await getProContext(access.session.user.id);
	if (!z.uuid().safeParse(id).success) notFound();
	// Their practice's, or that of an agenda a structure runs: for its team, or for them.
	const found = await threadOrganization(
		getDb(),
		id,
		[practice ?? [], structures, hostedAgendas].flat().map((item) => item.organizationId),
	);
	const organizationId = found ?? practice?.organizationId;
	if (!organizationId) notFound();
	const isPractice = organizationId === practice?.organizationId;
	const structure = structures.find((item) => item.organizationId === organizationId);
	const t = await getTranslations({ locale, namespace: "PatientMessages.page" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.patientMessages}
			current={PRO_ROUTES.patientMessages}
			title={t("threadTitle")}
		>
			<div className="flex flex-col gap-8">
				<MessageThread
					organizationId={organizationId}
					appointmentId={id}
					withAppointment
					structureId={structure?.organizationId}
				/>
				<AccessNote isOwner={isPractice && practice.isOwner} />
				{isPractice ? (
					<p>
						<Link href={PRO_ROUTES.patientMessages} className={`link ${standaloneLink}`}>
							{t("back")}
						</Link>
					</p>
				) : null}
			</div>
		</ProShell>
	);
}

export default async function ThreadPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Thread locale={locale} id={id} />
		</Suspense>
	);
}
