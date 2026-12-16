import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AccessNote } from "~/components/pro/agenda/agenda-shared";
import { MessageThreads } from "~/components/pro/agenda/message-threads";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { patientMessagesOffered } from "~/server/booking/config";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/messages-patients">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "PatientMessages.page" });
	return { title: t("title"), robots: NO_INDEX };
}

async function Messages({ locale }: { locale: Locale }) {
	if (!patientMessagesOffered(locale)) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "PatientMessages.page" });
	const { practice } = await getProContext(access.session.user.id);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.patientMessages}
			current={PRO_ROUTES.patientMessages}
			title={t("title")}
			lead={t("lead")}
		>
			{practice ? (
				<div className="flex flex-col gap-8">
					<MessageThreads organizationId={practice.organizationId} />
					<AccessNote isOwner={practice.isOwner} />
				</div>
			) : (
				<NoPractice locale={locale} />
			)}
		</ProShell>
	);
}

export default async function MessagesPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Messages locale={locale} />
		</Suspense>
	);
}
