import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ClientIsland, VIDEO_CALL_MESSAGES } from "~/components/client-island";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { PatientCall } from "~/components/teleconsultation/patient-call";
import { marketOf } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { emergencyNumbersText } from "~/lib/emergency-numbers";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { teleconsultationEnabled } from "~/server/teleconsultation/config";
import { TRPCReactProvider } from "~/trpc/client";

/*
 * `/rdv/teleconsultation#t={token}`: the patient's side of an appointment held by video, opened
 * with the token of their manage link, read in the browser from the fragment. Its document is the
 * only public one that may use the camera and reach the media server (~/lib/security-headers).
 */

type Props = PageProps<"/[locale]/rdv/teleconsultation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Teleconsultation.patient" });
	return { title: t("metaTitle"), robots: NO_INDEX, referrer: "no-referrer" };
}

async function Dynamic({ locale }: { locale: Locale }) {
	await connection();
	// After the request is read: the flag is the running server's, not the build's.
	if (!teleconsultationEnabled()) notFound();
	return (
		<ClientIsland locale={locale} namespaces={VIDEO_CALL_MESSAGES}>
			<TRPCReactProvider>
				<PatientCall emergency={emergencyNumbersText(marketOf(locale), locale)} />
			</TRPCReactProvider>
		</ClientIsland>
	);
}

export default async function PatientCallPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Teleconsultation.patient" });
	return (
		<PublicPage locale={locale} href="/rdv/teleconsultation">
			<PageFrame title={t("title")}>
				<div className="max-w-4xl">
					<Suspense fallback={<p className="text-body text-ink">{t("loading")}</p>}>
						<Dynamic locale={locale} />
					</Suspense>
				</div>
			</PageFrame>
		</PublicPage>
	);
}
