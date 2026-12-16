import { NEW_PATIENT_ALERT_RADII } from "@apercura/core/new-patient-alerts";
import { instantToLocalDate } from "@apercura/core/time";
import { Button, Notice } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NewPatientAlertRadiusField } from "~/components/new-patient-alert-radius";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { placeLabel } from "~/lib/places";
import { civilDateText } from "~/lib/schedule-text";
import { getDb } from "~/server/db";
import { readAlertToken } from "~/server/new-patient-alerts/address";
import { newPatientAlertsOffered } from "~/server/new-patient-alerts/config";
import { alertsAction } from "~/server/new-patient-alerts/links";
import { type AlertView, alertsOf } from "~/server/new-patient-alerts/service";
import { scheduleTimeZone } from "~/server/schedule/time-zone";

export const instant = false;

type Props = PageProps<"/[locale]/alerte-nouveaux-patients/gerer">;

const PATH = "/alerte-nouveaux-patients/gerer";

/**
 * What the button just pressed did, as the route that acts writes it in the address. Stopping
 * everything needs no line: the page then says that nothing is left.
 */
const DONE = ["confirm", "radius", "renew", "stop"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.manage" });
	return { title: t("metaTitle"), robots: NO_INDEX, referrer: "no-referrer" };
}

/**
 * Where the link of every message leads: what the address asked, with a button for each thing to
 * do. Opening it changes nothing, mail scanners follow every link; each button posts a plain form
 * to the route that acts, which comes back here. It never names the address.
 */
async function Alerts({ locale, searchParams }: { locale: Locale } & Pick<Props, "searchParams">) {
	// The flag and the clock are the running server's, not the build's.
	await connection();
	const { token, fait } = await searchParams;
	if (!newPatientAlertsOffered(locale)) notFound();
	const value = typeof token === "string" ? token : "";
	const recipientId = readAlertToken(value);
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.manage" });
	const alerts = recipientId ? await alertsOf(getDb(), recipientId, Date.now()) : [];
	const state = !recipientId ? "invalid" : alerts.length > 0 ? "some" : "none";
	const done = recipientId ? DONE.find((kind) => kind === fait) : undefined;
	const action = alertsAction(locale, value);
	const text = {
		some: { title: t("title"), body: t("body") },
		none: { title: t("noneTitle"), body: t("noneBody") },
		invalid: { title: t("invalidTitle"), body: t("invalidBody") },
	}[state];
	return (
		<PublicPage locale={locale} href={{ pathname: PATH, query: { token: value } }}>
			<PageFrame title={text.title} lead={text.body}>
				{done && state === "some" ? (
					<Notice tone="success" title={t(`done.${done}`)} className="max-w-2xl" />
				) : null}
				{alerts.map((alert) => (
					<Alert key={alert.id} locale={locale} alert={alert} action={action} />
				))}
				{alerts.length > 1 ? (
					<PageSection id="all-heading" title={t("allHeading")}>
						<form method="post" action={action}>
							<input type="hidden" name="kind" value="stop_all" />
							<Button type="submit">{t("stopAll")}</Button>
						</form>
					</PageSection>
				) : null}
			</PageFrame>
		</PublicPage>
	);
}

/** One alert: its state in words, then what can be done with it. */
async function Alert({
	locale,
	alert,
	action,
}: {
	locale: Locale;
	alert: AlertView;
	action: string;
}) {
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts" });
	const labels = await getTaxonomyLabels(locale);
	const headingId = `alert-${alert.id}`;
	const ends =
		alert.endsMs === null
			? null
			: civilDateText(
					instantToLocalDate(alert.endsMs, scheduleTimeZone("FR", null)).toString(),
					locale,
				);
	const fields = (kind: string) => (
		<>
			<input type="hidden" name="kind" value={kind} />
			<input type="hidden" name="alertId" value={alert.id} />
		</>
	);
	return (
		<PageSection
			id={headingId}
			title={t("what", {
				listing: labels.listing(alert.listingSlug) ?? alert.listingSlug,
				place: placeLabel(alert.place, "FR", locale),
				radius: alert.radiusKm,
			})}
			intro={ends === null ? t("manage.unconfirmed") : t("manage.active", { date: ends })}
		>
			<div className="flex flex-col items-start gap-6">
				{ends === null ? (
					<form method="post" action={action}>
						{fields("confirm")}
						<Button type="submit" intent="stamp" size="lg" aria-describedby={headingId}>
							{t("manage.confirm")}
						</Button>
					</form>
				) : (
					<>
						{alert.renewable ? (
							<form method="post" action={action}>
								{fields("renew")}
								<Button type="submit" intent="stamp" size="lg" aria-describedby={headingId}>
									{t("manage.renew")}
								</Button>
							</form>
						) : null}
						<form method="post" action={action} className="flex flex-col items-start gap-4">
							{fields("radius")}
							<NewPatientAlertRadiusField
								label={t("form.radius")}
								name="radiusKm"
								defaultValue={String(alert.radiusKm)}
								options={NEW_PATIENT_ALERT_RADII.map((radius) => ({
									value: String(radius),
									label: t("form.radiusOption", { radius }),
								}))}
							/>
							<Button type="submit" aria-describedby={headingId}>
								{t("manage.radius")}
							</Button>
						</form>
					</>
				)}
				<form method="post" action={action}>
					{fields("stop")}
					<Button type="submit" aria-describedby={headingId}>
						{t("manage.stop")}
					</Button>
				</form>
			</div>
		</PageSection>
	);
}

export default async function NewPatientAlertsManagePage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.manage" });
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
			<Alerts locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
