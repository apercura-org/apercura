import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NotificationList } from "~/components/pro/notification-list";
import { NotificationSettings } from "~/components/pro/notification-settings";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { notificationsOffered } from "~/server/notifications/config";
import { SETTINGS_ANCHOR } from "~/server/notifications/links";
import { HydrateClient, prefetch, trpc } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/notifications">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Notifications" });
	return {
		title: t("metaTitle"),
		robots: NO_INDEX,
		// Added to an iPhone's Home Screen from here, the site opens as an app: only then can it
		// show notifications (src/app/pro.webmanifest).
		manifest: `/pro.webmanifest?locale=${locale}`,
	};
}

async function Notifications({ locale }: { locale: Locale }) {
	await requireProAccess(locale, ["ready"]);
	// The proxy answers the real 404 (`hiddenNotificationsPage`); this one holds without it. After
	// the session is read: the flag is the running server's, not the build's.
	if (!notificationsOffered(locale)) notFound();
	const t = await getTranslations({ locale, namespace: "Notifications" });
	await Promise.all([
		prefetch(
			trpc.notifications.list.infiniteQueryOptions(
				{ locale },
				{ getNextPageParam: (page) => page.next ?? undefined },
			),
		),
		prefetch(trpc.notifications.settings.queryOptions()),
	]);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.notifications}
			current={PRO_ROUTES.notifications}
			title={t("title")}
			lead={t("lead")}
		>
			<HydrateClient>
				<div className="flex flex-col gap-16">
					<NotificationList />
					<NotificationSettings id={SETTINGS_ANCHOR} />
				</div>
			</HydrateClient>
		</ProShell>
	);
}

export default async function NotificationsPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Notifications locale={locale} />
		</Suspense>
	);
}
