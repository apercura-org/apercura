import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { Inbox } from "~/components/pro/messages/inbox";
import { MessageSetting } from "~/components/pro/messages/message-setting";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { colleagueLabels } from "~/lib/colleague-labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getDb } from "~/server/db";
import { locumEnabled } from "~/server/locum/config";
import { hasLicence } from "~/server/locum/licences";
import { locumPractice } from "~/server/locum/practice";
import { messagingEnabled } from "~/server/messaging/config";
import { messagingSettingsOf, standing } from "~/server/messaging/people";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/messagerie">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Messaging.inboxPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Messages({ locale }: { locale: Locale }) {
	if (!messagingEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const userId = access.session.user.id;
	const db = getDb();
	const t = await getTranslations({ locale, namespace: "Messaging.inboxPage" });
	const writes = (await standing(db, userId)) !== null;
	// Without a page of their own, a student or a member of a practice still reads here what they
	// write about replacements.
	const { practices } = await getProContext(userId);
	const reads =
		writes ||
		locumPractice(practices) !== undefined ||
		(locumEnabled() && (await hasLicence(db, userId)));
	const { occupations } = await colleagueLabels(locale);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.messages}
			current={PRO_ROUTES.messages}
			title={t("title")}
			lead={t("lead")}
		>
			{reads ? (
				<>
					{writes ? (
						<div>
							<Link href={PRO_ROUTES.messagesNew} className={buttonClass("stamp")}>
								{t("write")}
							</Link>
						</div>
					) : null}
					<Inbox labels={{ occupations }} writes={writes} />
					{writes ? <MessageSetting initial={await messagingSettingsOf(db, userId)} /> : null}
				</>
			) : (
				<EmptyState
					title={t("notEligible.title")}
					description={t("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
							{t("notEligible.action")}
						</Link>
					}
				/>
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
