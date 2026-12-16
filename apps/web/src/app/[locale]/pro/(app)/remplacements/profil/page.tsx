import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { LocumProfileForm } from "~/components/pro/locum/profile-form";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/profil">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.profilePage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Profile({ locale }: { locale: Locale }) {
	if (!locumEnabled()) notFound();
	await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.profilePage" });
	const tHub = await getTranslations({ locale, namespace: "Locum.hub" });
	const labels = await getTaxonomyLabels(locale);
	const { standing, profile } = await caller.locum.profile.get();
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={standing ? t("lead") : undefined}
		>
			{standing ? (
				<>
					<div className="flex max-w-[65ch] flex-col gap-1">
						<p className="text-body font-semibold text-ink">{standing.name}</p>
						<p className="text-body text-ink">{labels.listing(standing.listingSlug)}</p>
						<p className="text-meta text-ink-muted">
							{t(standing.licence ? "fromLicence" : "fromPage")}
						</p>
					</div>
					<LocumProfileForm initial={profile} />
					<p>
						<Link href={PRO_ROUTES.locum} className={`link ${standaloneLink}`}>
							{t("back")}
						</Link>
					</p>
				</>
			) : (
				<EmptyState
					title={tHub("notEligible.title")}
					description={tHub("notEligible.body")}
					action={
						<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
							{tHub("notEligible.action")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function LocumProfilePage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Profile locale={locale} />
		</Suspense>
	);
}
