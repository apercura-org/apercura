import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { colleagueLine } from "~/components/pro/messages/colleague-line";
import { DirectConversation } from "~/components/pro/messages/direct-conversation";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { practitionerPageLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { colleagueLabels } from "~/lib/colleague-labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { siteOrigin } from "~/lib/site-url";
import { requireProAccess } from "~/server/auth/guard";
import { messagingEnabled } from "~/server/messaging/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/messagerie/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Messaging.conversationPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Conversation({ locale, id }: { locale: Locale; id: string }) {
	if (!messagingEnabled()) notFound();
	await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const conversation = await caller.messaging.get({ conversationId: id }).catch(() => null);
	if (!conversation) notFound();
	const t = await getTranslations({ locale, namespace: "Messaging.conversationPage" });
	const { other } = conversation;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.messages}
			current={PRO_ROUTES.messages}
			title={other ? t("title", { name: other.name }) : t("titleGone")}
			lead={other ? colleagueLine(await colleagueLabels(locale), other) : undefined}
		>
			<DirectConversation initial={conversation} origin={siteOrigin()} />
			<div className="flex flex-wrap gap-x-6">
				<Link href={PRO_ROUTES.messages} className={`link ${standaloneLink}`}>
					{t("back")}
				</Link>
				{other ? (
					<Link
						href={{ pathname: "/praticien/[slug]", params: { slug: other.slug } }}
						locale={practitionerPageLocale("FR", locale)}
						className={`link ${standaloneLink}`}
					>
						{t("page")}
					</Link>
				) : null}
			</div>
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
