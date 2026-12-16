"use client";

import { useTranslations } from "next-intl";
import { errorCode } from "../agenda/agenda-shared";

const KNOWN_ERRORS = [
	"NOT_ELIGIBLE",
	"NOT_FOUND",
	"UNAVAILABLE",
	"ALREADY_ASKED",
	"ALREADY_OPEN",
	"CONVERSATION_CLOSED",
	"TOO_MANY_REQUESTS",
] as const;

/** The sentence of a refusal of the messages, or the generic one. */
export function useMessagingError() {
	const t = useTranslations("Messaging.errors");
	const tCommon = useTranslations("Agenda.common");
	return (error: unknown): string => {
		const code = KNOWN_ERRORS.find((known) => known === errorCode(error));
		return code ? t(code) : tCommon("failed");
	};
}
