import { Button } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AuthFrame } from "~/components/pro/auth-frame";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { getDb } from "~/server/db";
import { notificationsOffered } from "~/server/notifications/config";
import { unsubscribeAction } from "~/server/notifications/links";
import { readUnsubscribeToken, receivesTopicEmails } from "~/server/notifications/unsubscribe";

export const instant = false;

type Props = PageProps<"/[locale]/pro/notifications/desabonnement">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Notifications.unsubscribe" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/**
 * Where an email's "Stop these emails" link leads, signed in or not. Opening it changes nothing:
 * mail scanners follow every link. The button posts a plain form to the route mail clients use
 * (`/api/notifications/unsubscribe`), which comes back here; the page then reads that the
 * emails are off.
 */
async function Unsubscribe({
	locale,
	searchParams,
}: { locale: Locale } & Pick<Props, "searchParams">) {
	const { token } = await searchParams;
	// After the request is read: the flag is the running server's, not the build's.
	if (!notificationsOffered(locale)) notFound();
	const value = typeof token === "string" ? token : "";
	const target = readUnsubscribeToken(value);
	const receives = target ? await receivesTopicEmails(getDb(), target) : null;
	const t = await getTranslations({ locale, namespace: "Notifications" });
	const topic = target ? t(`topics.${target.topic}.name`) : "";
	const state = receives === null ? "invalid" : receives ? "ask" : "done";
	const text = {
		ask: { title: t("unsubscribe.title"), body: t("unsubscribe.body", { topic }) },
		done: { title: t("unsubscribe.doneTitle"), body: t("unsubscribe.doneBody", { topic }) },
		invalid: { title: t("unsubscribe.invalidTitle"), body: t("unsubscribe.invalidBody") },
	}[state];
	return (
		<AuthFrame
			locale={locale}
			pathname={PRO_ROUTES.notificationsUnsubscribe}
			title={text.title}
			lead={text.body}
			messages={[]}
		>
			<div className="flex flex-col items-start gap-6">
				{state === "ask" ? (
					<form method="post" action={unsubscribeAction(locale, value)}>
						<Button type="submit" intent="stamp">
							{t("unsubscribe.confirm")}
						</Button>
					</form>
				) : null}
				<Link href={PRO_ROUTES.notifications} className="link inline-flex min-h-11 items-center">
					{t("unsubscribe.settings")}
				</Link>
			</div>
		</AuthFrame>
	);
}

export default async function UnsubscribePage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Unsubscribe locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
