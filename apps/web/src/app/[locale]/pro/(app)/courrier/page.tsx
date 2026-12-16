import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { redirect } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { claimLettersEnabled } from "~/server/claims/letters/config";
import { claimAwaitingCode } from "~/server/claims/letters/service";
import { getDb } from "~/server/db";

export const instant = false;

type Props = PageProps<"/[locale]/pro/courrier">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ClaimLetter" });
	return { title: t("claimant.metaTitle"), robots: NO_INDEX };
}

/**
 * The short address printed on the letter (FEATURE_CLAIM_BY_POST): it leads to the claim whose code
 * is awaited, once signed in, or to the start of a claim when there is none.
 */
async function ToClaim({ locale }: { locale: Locale }): Promise<null> {
	if (!claimLettersEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"], { pathname: "/pro/courrier" });
	const claimId = await claimAwaitingCode(getDb(), access.session.user.id);
	return redirect({
		href: claimId
			? { pathname: "/pro/revendiquer/[id]", params: { id: claimId } }
			: PRO_ROUTES.claimStart,
		locale,
	});
}

export default async function LetterPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<ToClaim locale={locale} />
		</Suspense>
	);
}
