import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { AssistantTabs } from "~/components/pro/voice/assistant-tabs";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";
import { VOICE_COUNTRY, voiceAssistantEnabled } from "~/server/voice/enabled";

export const instant = false;

type Props = PageProps<"/[locale]/pro/assistant">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "VoiceAssistant.page" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Assistant({ locale }: { locale: Locale }) {
	if (!voiceAssistantEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "VoiceAssistant.page" });
	const { practice } = await getProContext(access.session.user.id);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.assistant}
			current={PRO_ROUTES.assistant}
			title={t("title")}
			lead={t("lead")}
		>
			{practice?.country === VOICE_COUNTRY ? (
				<AssistantTabs organizationId={practice.organizationId} isOwner={practice.isOwner} />
			) : (
				<NoPractice locale={locale} />
			)}
		</ProShell>
	);
}

export default async function AssistantPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Assistant locale={locale} />
		</Suspense>
	);
}
