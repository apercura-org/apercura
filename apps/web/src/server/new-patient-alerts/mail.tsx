import { newPatientAlertEnd } from "@apercura/core/new-patient-alerts";
import type { NewPatientsStatus } from "@apercura/core/new-patients";
import { instantToLocalDate } from "@apercura/core/time";
import { render } from "@react-email/render";
import { createTranslator } from "next-intl";
import {
	NewPatientAlertEmail,
	type NewPatientAlertEmailProps,
} from "~/emails/new-patient-alert-email";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { newPatientsKey } from "~/lib/new-patients-text";
import { placeLabel } from "~/lib/places";
import { civilDateText } from "~/lib/schedule-text";
import { appOrigin, practitionerPageUrl } from "~/server/booking/format";
import { type MailTransport, smtpTransport } from "~/server/booking/outbox-worker";
import { scheduleTimeZone } from "~/server/schedule/time-zone";
import { alertToken } from "./address";
import { ALERT_LIMITS } from "./config";
import { alertsAction, alertsPage } from "./links";
import type { AlertPlace } from "./places";

/*
 * The messages of the alerts: what was asked, the pages found, and one signed link to see, change
 * or stop it all. They hold nothing about the person but the specialty and the town they gave.
 */

/** What an alert asks for, as its messages and its page write it. */
export type AskedFor = { listingSlug: string; place: AlertPlace; radiusKm: number };

/** A page found for an alert. */
export type FoundPage = {
	practitionerId: number;
	meters: number;
	slug: string;
	titleCode: string | null;
	firstName: string;
	lastName: string;
	town: string | null;
	regionCode: string | null;
	status: NewPatientsStatus;
	asFamilyDoctor: boolean | null;
	confirmedMs: number;
};

/**
 * The answer to a request: to confirm it, or what its owner alone may read, that the same alert
 * already runs or that the address has as many as it may.
 */
export type AnswerKind = "confirm" | "already" | "full";

function textsOf(locale: Locale) {
	const messages = messagesFor(locale);
	const t = createTranslator({ locale, messages, namespace: "NewPatientAlerts" });
	const tStatement = createTranslator({ locale, messages, namespace: "Schedule.newPatients" });
	const tTaxonomy = createTranslator({ locale, messages, namespace: "taxonomy" });
	const frame = createTranslator({ locale, messages, namespace: "booking.email" });
	/** A taxonomy label: its codes come from the database. */
	const label = (key: string) =>
		tTaxonomy.has(key as never) ? tTaxonomy(key as never, { gender: "other" } as never) : null;
	const listing = (slug: string) => label(`listing.${slug}`) ?? slug;
	return {
		t,
		tStatement,
		listing,
		title: (code: string | null) => (code ? label(`title.${code}`) : null),
		what: ({ listingSlug, place, radiusKm }: AskedFor) =>
			t("what", {
				listing: listing(listingSlug),
				place: placeLabel(place, "FR", locale),
				radius: radiusKm,
			}),
		frame: {
			lang: locale,
			wordmark: frame("wordmark"),
			runningHead: t("email.runningHead"),
			footer: frame("footer"),
		},
		fallback: frame("fallback"),
	};
}

async function send(
	to: string,
	subject: string,
	props: NewPatientAlertEmailProps,
	headers?: Record<string, string>,
	transport?: MailTransport,
) {
	const element = <NewPatientAlertEmail {...props} />;
	const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
	const deliver = transport ?? (await smtpTransport());
	await deliver({ to: [to], subject, html, text, ...(headers ? { headers } : {}) });
}

/** One-click stop in mail clients (RFC 8058): it stops everything the address asked. */
function stopHeaders(locale: Locale, token: string) {
	return {
		"List-Unsubscribe": `<${appOrigin()}${alertsAction(locale, token)}>`,
		"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
	};
}

/** A civil day of France, in the message's language. */
const dayText = (ms: number, locale: Locale, regionCode: string | null = null) =>
	civilDateText(instantToLocalDate(ms, scheduleTimeZone("FR", regionCode)).toString(), locale);

export async function sendAnswer(
	input: AskedFor & { kind: AnswerKind; email: string; recipientId: string; locale: Locale },
) {
	const { kind, email, locale } = input;
	const { t, what, frame, fallback } = textsOf(locale);
	const key = `email.${kind}` as const;
	await send(email, t(`${key}.subject`), {
		...frame,
		preview: t(`${key}.subject`),
		title: t(`${key}.title`),
		paragraphs: [t(`${key}.body`, { what: what(input) })],
		action: {
			href: `${appOrigin()}${alertsPage(locale, alertToken(input.recipientId))}`,
			label: t(`${key}.action`),
			fallback,
		},
		notes: [t(`${key}.note`)],
	});
}

/** The day's message: the pages found for each alert, nearest first, 20 at most. */
export async function sendFound(
	input: {
		recipientId: string;
		email: string;
		locale: Locale;
		groups: (AskedFor & { pages: FoundPage[] })[];
	},
	transport?: MailTransport,
) {
	const { locale } = input;
	const { t, tStatement, listing, title, what, frame } = textsOf(locale);
	const token = alertToken(input.recipientId);
	let room: number = ALERT_LIMITS.pagesPerMessage;
	const more: { href: string; label: string }[] = [];
	const groups = input.groups.flatMap((group) => {
		const shown = group.pages.slice(0, room);
		room -= shown.length;
		const hidden = group.pages.length - shown.length;
		if (hidden > 0) {
			const search = new URLSearchParams({
				quoi: listing(group.listingSlug),
				ou: group.place.name,
				lieu: String(group.place.id),
				nouveaux: "1",
			});
			more.push({
				href: `${appOrigin()}${localePath(locale, "/recherche")}?${search}`,
				label: t("email.found.more", { count: hidden, what: what(group) }),
			});
		}
		if (shown.length === 0) return [];
		return [
			{
				heading: what(group),
				pages: shown.map((page) => ({
					name: [title(page.titleCode), page.firstName, page.lastName].filter(Boolean).join(" "),
					href: practitionerPageUrl(locale, page.slug),
					facts: [
						[listing(group.listingSlug), page.town].filter(Boolean).join(" · "),
						`${tStatement(newPatientsKey(page.status, page.asFamilyDoctor))} · ${tStatement(
							"statedOn",
							{ date: dayText(page.confirmedMs, locale, page.regionCode) },
						)}`,
					],
				})),
			},
		];
	});
	const count = input.groups.reduce((sum, group) => sum + group.pages.length, 0);
	await send(
		input.email,
		t("email.found.subject", { count }),
		{
			...frame,
			preview: t("email.found.preview"),
			title: t("email.found.title", { count }),
			paragraphs: [t("email.found.order")],
			groups,
			notes: [t("email.found.call"), t("email.found.frequency")],
			links: [
				...more,
				{ href: `${appOrigin()}${alertsPage(locale, token)}`, label: t("email.manage") },
			],
		},
		stopHeaders(locale, token),
		transport,
	);
}

/** Two weeks before an alert ends: whoever still looks says so, the others do nothing. */
export async function sendRenewal(
	input: {
		recipientId: string;
		email: string;
		locale: Locale;
		alerts: (AskedFor & { confirmedMs: number })[];
	},
	transport?: MailTransport,
) {
	const { locale } = input;
	const { t, what, frame, fallback } = textsOf(locale);
	const token = alertToken(input.recipientId);
	await send(
		input.email,
		t("email.renewal.subject"),
		{
			...frame,
			preview: t("email.renewal.subject"),
			title: t("email.renewal.title"),
			paragraphs: [
				t("email.renewal.body"),
				...input.alerts.map((alert) =>
					t("email.renewal.ends", {
						what: what(alert),
						date: dayText(newPatientAlertEnd(alert.confirmedMs), locale),
					}),
				),
			],
			action: {
				href: `${appOrigin()}${alertsPage(locale, token)}`,
				label: t("email.renewal.action"),
				fallback,
			},
			notes: [t("email.renewal.note")],
		},
		stopHeaders(locale, token),
		transport,
	);
}
