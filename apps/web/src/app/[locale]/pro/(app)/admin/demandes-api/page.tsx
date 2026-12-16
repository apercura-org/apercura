import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageSection } from "~/components/page-frame";
import { AdminApiKeys } from "~/components/pro/admin-api-keys";
import { AdminApiRequests } from "~/components/pro/admin-api-requests";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { proApiAdminEnabled } from "~/server/pro-api/config";
import { HydrateClient, prefetch, trpc } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/demandes-api">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ProApi.admin" });
	return { title: t("api.metaTitle"), robots: NO_INDEX };
}

async function ApiAccess({ locale }: { locale: Locale }) {
	await requirePlatformAdminPage(locale);
	if (!proApiAdminEnabled()) notFound();
	const t = await getTranslations({ locale, namespace: "ProApi.admin" });
	// Awaited: the screens read it with `useQuery`, which must find it settled (~/trpc/server).
	await Promise.all([
		prefetch(trpc.proApi.admin.requests.queryOptions({ status: "new" })),
		prefetch(trpc.proApi.admin.keys.queryOptions()),
	]);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminApi}
			current={PRO_ROUTES.adminApi}
			title={t("api.title")}
			lead={t("api.lead")}
		>
			<HydrateClient>
				<PageSection id="api-requests" title={t("requests.heading")}>
					<AdminApiRequests />
				</PageSection>
				<PageSection id="api-keys" title={t("keys.heading")} intro={t("keys.intro")}>
					<AdminApiKeys />
				</PageSection>
			</HydrateClient>
		</ProShell>
	);
}

export default async function ApiAccessPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<ApiAccess locale={locale} />
		</Suspense>
	);
}
