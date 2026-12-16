import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PracticeSiteEditor } from "~/components/pro/practice-site/practice-site-editor";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

// Where there are no practice sites, the proxy answers 404 before this page streams
// (`hiddenPracticeSitePage`).
export const instant = false;

type Props = PageProps<"/[locale]/pro/site">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "PracticeSiteEditor" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function PracticeSite({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "PracticeSiteEditor" });
	const page = (await getProContext(access.session.user.id)).ownPracticeSite;
	const data = page ? await caller.practiceSite.get({ organizationId: page.organizationId }) : null;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.practiceSite}
			current={PRO_ROUTES.practiceSite}
			title={t("title")}
			lead={data ? t("lead") : undefined}
		>
			{page && data ? (
				<PracticeSiteEditor organizationId={page.organizationId} data={data} />
			) : (
				<EmptyState
					title={t("empty.title")}
					description={t("empty.body")}
					action={
						<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
							{t("empty.action")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function PracticeSitePage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<PracticeSite locale={locale} />
		</Suspense>
	);
}
