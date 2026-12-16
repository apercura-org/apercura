import type { VoiceSentences } from "./engine";

/** Sentences to recognise in the tests; the spoken ones are the catalogs'. */
export const SENTENCES: VoiceSentences = {
	opening: "Bonjour, un assistant automatique vous répond.",
	emergency: "Raccrochez et appelez le 15 ou le 112.",
	limit: "LIMIT",
	unavailable: "UNAVAILABLE",
	cannotAnswer: "CANNOT ANSWER",
	repeat: "REPEAT",
	failedTransfer: "FAILED TRANSFER",
	failed: "FAILED",
	late: "LATE",
	dictate: "DICTATE",
	dictated: "DICTATED",
	dictatedBy: "NAME IN THE MESSAGE",
	transferring: "TRANSFERRING",
	goodbye: "GOODBYE",
	readBack: ({ startsAt, patient }) => `READ BACK ${startsAt} ${patient}`,
	booked: ({ startsAt }) => `BOOKED ${startsAt}`,
	cancelled: (startsAt) => `CANCELLED ${startsAt}`,
	messageTaken: "MESSAGE TAKEN",
	homeVisitTaken: "HOME VISIT TAKEN",
};
