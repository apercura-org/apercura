import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AdminLetters } from "~/components/pro/admin-letters";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { claimLettersEnabled } from "~/server/claims/letters/config";
import { HydrateClient, prefetch, trpc } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/courriers">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ClaimLetter" });
	return { title: t("admin.metaTitle"), robots: NO_INDEX };
}

async function Letters({ locale }: { locale: Locale }) {
	if (!claimLettersEnabled()) notFound();
	await requirePlatformAdminPage(locale);
	const t = await getTranslations({ locale, namespace: "ClaimLetter" });
	// Awaited: the queue reads it with `useQuery`, which must find it settled (~/trpc/server).
	await prefetch(trpc.claimLetters.queue.queryOptions());
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminLetters}
			current={PRO_ROUTES.adminLetters}
			title={t("admin.title")}
			lead={t("admin.lead")}
		>
			<HydrateClient>
				<AdminLetters />
			</HydrateClient>
		</ProShell>
	);
}

export default async function AdminLettersPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Letters locale={locale} />
		</Suspense>
	);
}
