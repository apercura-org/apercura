import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ManageAppointment } from "~/components/booking/manage-appointment";
import { ClientIsland, MANAGE_MESSAGES } from "~/components/client-island";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { TRPCReactProvider } from "~/trpc/client";

/*
 * `/rdv#t={token}`: a patient manages an appointment from the email link. The token lives in the
 * URL fragment, which browsers never send, so it never reaches the server or its logs; the page
 * reads it in the browser and posts it to `booking.manage.*`. Nothing here changes on GET (mail
 * scanners open links on their own). No referrer leaves the page (meta below, header in
 * next.config.ts) and it loads no third-party script.
 */

export async function generateMetadata({ params }: PageProps<"/[locale]/rdv">): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "booking.manage" });
	return { title: t("metaTitle"), robots: NO_INDEX, referrer: "no-referrer" };
}

/** Rendered per request (personal page, never cached by a CDN). */
async function Dynamic({ locale }: { locale: Locale }) {
	await connection();
	return (
		<ClientIsland locale={locale} namespaces={MANAGE_MESSAGES}>
			<TRPCReactProvider>
				<ManageAppointment />
			</TRPCReactProvider>
		</ClientIsland>
	);
}

export default async function ManagePage({ params }: PageProps<"/[locale]/rdv">) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "booking.manage" });
	return (
		<PublicPage locale={locale} href="/rdv">
			<PageFrame title={t("title")}>
				<div className="max-w-3xl">
					<Suspense fallback={<p className="text-body text-ink">{t("loading")}</p>}>
						<Dynamic locale={locale} />
					</Suspense>
				</div>
			</PageFrame>
		</PublicPage>
	);
}
