import type { Database } from "@apercura/db";
import { civilDateText } from "~/lib/schedule-text";
import { todayInParis } from "~/server/locum/clock";
import { emailLocale } from "~/server/mail/auth-emails";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { sendNotice } from "~/server/mail/notices";
import { proUrl, userContact } from "../notify";
import type { LetterConcern } from "./queue";

/** One email to the claimant about their letter. Throws when it cannot be sent. */
export async function sendLetterNotice(
	db: Database,
	letter: LetterConcern,
	kind: "claimLetterSent" | "claimLetterReminder" | "claimLetterReturned" | "claimLetterCancelled",
) {
	const contact = await userContact(db, letter.userId);
	if (!contact) return;
	await sendNotice({
		to: contact.email,
		locale: contact.locale,
		kind,
		values: {
			name: contact.name,
			page: letter.recipient,
			until: letter.expiresAt
				? civilDateText(todayInParis(letter.expiresAt.getTime()), emailLocale(contact.locale))
				: "",
		},
		actionUrl: proUrl(
			{ pathname: "/pro/revendiquer/[id]", params: { id: letter.claimId } },
			contact.locale,
		),
	});
}

/** The same for what is already done: the claim's page says it too, a lost email undoes nothing. */
export async function tellLetters(
	db: Database,
	letters: readonly LetterConcern[],
	kind: Parameters<typeof sendLetterNotice>[2],
) {
	for (const letter of letters) {
		try {
			await sendLetterNotice(db, letter, kind);
		} catch (error) {
			console.error(`Letter email failed: ${mailErrorSummary(error)}`);
		}
	}
}
