import { Button } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { waitlistEnabled } from "~/server/booking/config";
import { waitlistWithdrawalAction } from "~/server/booking/format";
import { isWaiting, readWithdrawalToken } from "~/server/booking/waitlist/withdraw";
import { getDb } from "~/server/db";

export const instant = false;

type Props = PageProps<"/[locale]/rdv/liste-attente">;

const PATH = "/rdv/liste-attente";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "booking.waitlistPage" });
	return { title: t("metaTitle"), robots: NO_INDEX, referrer: "no-referrer" };
}

/**
 * Where the link "Leave the waiting list" of an email leads. Opening it changes nothing: mail
 * scanners follow every link. The button posts a plain form to the route mail clients use
 * (`/api/waitlist/withdraw`), which comes back here; the page then reads that the entry is gone.
 * It names neither the person nor the practitioner.
 */
async function Withdrawal({
	locale,
	searchParams,
}: { locale: Locale } & Pick<Props, "searchParams">) {
	const { token } = await searchParams;
	// After the request is read: the flag is the running server's, not the build's.
	if (!waitlistEnabled()) notFound();
	const value = typeof token === "string" ? token : "";
	const entryId = readWithdrawalToken(value);
	const t = await getTranslations({ locale, namespace: "booking.waitlistPage" });
	const state = !entryId ? "invalid" : (await isWaiting(getDb(), entryId)) ? "ask" : "done";
	const text = {
		ask: { title: t("title"), body: t("body") },
		done: { title: t("doneTitle"), body: t("doneBody") },
		invalid: { title: t("invalidTitle"), body: t("invalidBody") },
	}[state];
	return (
		<PublicPage locale={locale} href={{ pathname: PATH, query: { token: value } }}>
			<PageFrame title={text.title} lead={text.body}>
				{state === "ask" ? (
					<form method="post" action={waitlistWithdrawalAction(locale, value)}>
						<Button type="submit" intent="stamp" size="lg">
							{t("confirm")}
						</Button>
					</form>
				) : null}
			</PageFrame>
		</PublicPage>
	);
}

export default async function WaitlistWithdrawalPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "booking.waitlistPage" });
	return (
		<Suspense
			fallback={
				<PublicPage locale={locale} href={PATH}>
					<PageFrame title={t("metaTitle")} lead={t("loading")}>
						{null}
					</PageFrame>
				</PublicPage>
			}
		>
			<Withdrawal locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
