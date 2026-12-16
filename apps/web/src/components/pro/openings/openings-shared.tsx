"use client";

import type { AnswerStatus, OpeningStatus } from "@apercura/core/openings";
import { Badge } from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { openingText } from "~/lib/opening-text";
import { errorCode } from "../agenda/agenda-shared";

/** Codes of the openings' services that have their own sentence. */
const KNOWN_ERRORS = [
	"NOT_ELIGIBLE",
	"PRACTICE_NOT_ELIGIBLE",
	"LOCUM_NOT_ELIGIBLE",
	"UNKNOWN_SITE",
	"STALE_REVISION",
	"TRANSITION_REFUSED",
	"KIND_LOCKED",
	"PAST_START",
	"TEXT_NAMES_YOU",
	"TEXT_HAS_CONTACT",
	"TOO_MANY_LIVE",
	"OPENING_CLOSED",
	"ALREADY_ANSWERED",
	"ANSWER_CLOSED",
	"TOO_MANY_REQUESTS",
] as const;

/** The sentence of a refusal, or the generic one. */
export function useOpeningError() {
	const t = useTranslations("Openings.errors");
	const tCommon = useTranslations("Agenda.common");
	return (error: unknown): string => {
		const code = KNOWN_ERRORS.find((known) => known === errorCode(error));
		return code ? t(code) : tCommon("failed");
	};
}

/** The words every screen of the openings shares. */
export const useOpeningText = (labels: LocumLabels) =>
	openingText(useTranslations("Openings.common"), useFormatter(), labels);

export function OpeningBadge({ status }: { status: OpeningStatus }) {
	const t = useTranslations("Openings.common");
	return <Badge>{t(`status.${status}`)}</Badge>;
}

export function AnswerBadge({ status }: { status: AnswerStatus }) {
	const t = useTranslations("Openings.common");
	return (
		<Badge tone={status === "accepted" ? "stamp" : "ink"}>{t(`answerStatus.${status}`)}</Badge>
	);
}
