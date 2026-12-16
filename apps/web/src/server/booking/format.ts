import type { Locale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { slotParts, slotTime } from "~/lib/slot-format";

/** Origin of the public site, from APP_URL (emails, .ics UIDs). */
export function appOrigin(): string {
	try {
		return process.env.APP_URL ? new URL(process.env.APP_URL).origin : "http://localhost:3000";
	} catch {
		return "http://localhost:3000";
	}
}

/**
 * The patient's manage page. The token travels in the URL fragment, which browsers never send
 * to the server (so it never reaches access logs); the page posts it to `booking.manage.*`.
 */
export function manageUrl(locale: Locale, token: string): string {
	return `${appOrigin()}${localePath(locale, "/rdv")}#t=${token}`;
}

/** The patient's call, for an appointment held by video: the same token, in the fragment too. */
export function videoCallUrl(locale: Locale, token: string): string {
	return `${appOrigin()}${localePath(locale, "/rdv/teleconsultation")}#t=${token}`;
}

/** The page that asks before taking someone off the waiting list. */
export function waitlistWithdrawalPage(locale: Locale, token: string): string {
	return `${localePath(locale, "/rdv/liste-attente")}?${new URLSearchParams({ token })}`;
}

/** Where its button, and mail clients, post. */
export function waitlistWithdrawalAction(locale: Locale, token: string): string {
	return `/api/waitlist/withdraw?${new URLSearchParams({ locale, token })}`;
}

/** The practitioner's public page, where a patient can choose another time. */
export function practitionerPageUrl(locale: Locale, slug: string): string {
	return `${appOrigin()}${localePath(locale, "/praticien/[slug]", { slug })}`;
}

/** The practice's day in the agenda ("Today"). */
export function agendaUrl(locale: Locale, structureId: string | null = null): string {
	// A structure's team opens the structure's agenda, which is not a page of their own practice.
	const path = structureId
		? localePath(locale, "/pro/structures/[id]/agenda", { id: structureId })
		: localePath(locale, "/pro/aujourdhui");
	return `${appOrigin()}${path}`;
}

/** The page where an invited person joins a practice. */
export function invitationUrl(locale: Locale, invitationId: string): string {
	return `${appOrigin()}${localePath(locale, "/pro/invitation/[id]", { id: invitationId })}`;
}

/**
 * Date and time of an instant in the site's time zone. When clocks go back and the wall-clock
 * time occurs twice, the time carries its UTC offset.
 */
export function formatSlot(ms: number, timeZone: string, locale: Locale) {
	const parts = slotParts(ms, timeZone, locale);
	return { date: parts.date, time: slotTime(parts), shortDate: parts.shortDate };
}

/** Email address inside MAIL_FROM (`Name <address>` or a bare address). */
export function senderAddress(): { name: string; email: string } {
	const from = process.env.MAIL_FROM ?? "Apercura <no-reply@localhost>";
	const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
	return match
		? { name: match[1] || "Apercura", email: match[2] ?? "no-reply@localhost" }
		: { name: "Apercura", email: from.trim() };
}
