import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { ConversationView } from "~/components/pro/locum/conversation-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { siteOrigin } from "~/lib/site-url";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/messages/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.conversationPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Conversation({ locale, id }: { locale: Locale; id: string }) {
	if (!locumEnabled()) notFound();
	await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const conversation = await caller.locum.messages.get({ conversationId: id }).catch(() => null);
	if (!conversation) notFound();
	const t = await getTranslations({ locale, namespace: "Locum.conversationPage" });
	const { other, side } = conversation;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={other ? t("title", { name: other }) : t("titleGone")}
			lead={t(side === "practice" ? "practiceLead" : "locumLead")}
		>
			<ConversationView initial={conversation} origin={siteOrigin()} />
			<p>
				<Link
					href={{
						pathname: "/pro/remplacements",
						query: { cote: side === "practice" ? "cabinet" : "remplacant" },
					}}
					className={`link ${standaloneLink}`}
				>
					{t("back")}
				</Link>
			</p>
		</ProShell>
	);
}

export default async function ConversationPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Conversation locale={locale} id={id} />
		</Suspense>
	);
}
