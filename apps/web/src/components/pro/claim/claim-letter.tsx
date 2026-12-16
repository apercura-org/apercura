"use client";

import { LETTER_CODE_LENGTH, parseLetterCode } from "@apercura/core/claim-letter";
import { Button, Form, Notice, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { CheckBadge, type CheckStatus, ClaimSection } from "./claim-section";

export type LetterData = inferRouterOutputs<AppRouter>["claimLetters"]["get"];

/** The code typed ended its letter, or found it ended: where the letter stands says why. */
const ENDINGS = new Set(["EXPIRED", "TOO_MANY_ATTEMPTS", "ADDRESS_CHANGED"]);
/** The other error codes `ClaimLetter.claimant.errors` names. */
const ERRORS = new Set([
	"INVALID_CODE",
	"LETTER_PENDING",
	"LETTER_LIMIT",
	"METHOD_UNAVAILABLE",
	"NOT_OPEN",
	"FROZEN",
]);

/**
 * The claim proved by post (FEATURE_CLAIM_BY_POST): the address of the register, which nobody can
 * change here, where the letter stands, and the code it carries.
 */
export function ClaimLetter({
	claimId,
	data,
	status,
	isStructure,
}: {
	claimId: string;
	data: LetterData;
	status: CheckStatus;
	/** The code then stands for the call: a document and an administrator are needed too. */
	isStructure: boolean;
}) {
	const t = useTranslations("ClaimLetter.claimant");
	const format = useFormatter();
	const router = useRouter();
	const trpc = useTRPC();
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const { address, letter } = data;

	const onSuccess = () => {
		setError(null);
		setCode("");
		router.refresh();
	};
	const onError = (cause: { message?: string; data?: { code?: string } | null }) => {
		const key = cause.message ?? "";
		if (ENDINGS.has(key)) return onSuccess();
		const other = cause.data?.code === "TOO_MANY_REQUESTS" ? "TOO_MANY" : "generic";
		setError(ERRORS.has(key) ? key : other);
		// A wrong code leaves one attempt less, which the field's hint counts.
		router.refresh();
	};
	const options = { onSuccess, onError };
	const request = useMutation(trpc.claimLetters.request.mutationOptions(options));
	const giveUp = useMutation(trpc.claimLetters.giveUp.mutationOptions(options));
	const redeem = useMutation(trpc.claimLetters.redeem.mutationOptions(options));

	const live = letter?.status === "requested" || letter?.status === "sent";
	const shown = live ? { recipient: letter.recipient, lines: letter.lines } : address;
	const date = (value: Date) => format.dateTime(new Date(value), { dateStyle: "long" });
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		// A slip of the keyboard is caught here: it does not cost an attempt.
		if (!parseLetterCode(code)) {
			setError("MALFORMED");
			return;
		}
		redeem.mutate({ claimId, code });
	};
	const fieldError = error === "MALFORMED" || error === "INVALID_CODE";

	const state = !letter
		? null
		: letter.status === "requested"
			? t("state.requested", { date: date(letter.requestedAt) })
			: letter.status === "sent" && letter.sentAt && letter.expiresAt
				? t("state.sent", { sent: date(letter.sentAt), until: date(letter.expiresAt) })
				: letter.status === "cancelled"
					? t(`state.cancelled.${letter.cancelReason ?? "admin"}`)
					: letter.status === "returned" ||
							letter.status === "expired" ||
							letter.status === "failed"
						? t(`state.${letter.status}`)
						: null;

	return (
		<ClaimSection
			id="claim-letter"
			title={t("title")}
			status={<CheckBadge status={status} />}
			lead={t(isStructure ? "structureLead" : "lead")}
		>
			{status === "passed" ? (
				<p className="text-body text-ink">{t(isStructure ? "structureDone" : "done")}</p>
			) : (
				<>
					{shown ? (
						<div className="flex flex-col gap-1">
							<p id="claim-letter-address" className="type-caption text-ink">
								{t("addressLabel")}
							</p>
							<address
								aria-labelledby="claim-letter-address"
								className="text-body text-ink not-italic"
							>
								{[shown.recipient, ...shown.lines].map((line) => (
									<span key={line} className="block">
										{line}
									</span>
								))}
							</address>
							<p className="max-w-[60ch] text-meta text-ink-muted">{t("addressHint")}</p>
						</div>
					) : null}
					{state ? (
						<Notice
							tone={live || letter?.cancelReason === "claimant" ? "info" : "error"}
							title={state}
							role="status"
						/>
					) : null}
					{error && !fieldError ? (
						<Notice tone="error" title={t(`errors.${error}` as "errors.generic")} />
					) : null}

					{live && letter.canType ? (
						<Form onSubmit={onSubmit}>
							<TextField
								label={t("code.label")}
								description={t("code.hint", { count: letter.attemptsLeft })}
								value={code}
								onChange={(value) => {
									setCode(value);
									setError(null);
								}}
								isRequired
								isInvalid={fieldError}
								errorMessage={fieldError ? t(`errors.${error}` as "errors.generic") : undefined}
								autoComplete="one-time-code"
								// Room for the hyphen the letter prints, and a space or two.
								maxLength={LETTER_CODE_LENGTH + 4}
								inputClassName="tabular uppercase"
								className="max-w-xs"
							/>
							<div>
								<Button
									type="submit"
									intent="stamp"
									isPending={redeem.isPending}
									pendingLabel={t("pending")}
								>
									{t("code.submit")}
								</Button>
							</div>
						</Form>
					) : null}

					{live ? (
						<div>
							<Button
								intent="quiet"
								isPending={giveUp.isPending}
								pendingLabel={t("pending")}
								onPress={() => giveUp.mutate({ claimId })}
							>
								{t("giveUp")}
							</Button>
						</div>
					) : data.limitReached ? (
						<p className="max-w-[60ch] text-body text-ink">{t("errors.LETTER_LIMIT")}</p>
					) : address ? (
						<div className="flex flex-col gap-3">
							<div>
								<Button
									intent="ink"
									isPending={request.isPending}
									pendingLabel={t("pending")}
									onPress={() => request.mutate({ claimId })}
								>
									{t(letter ? "requestAgain" : "request")}
								</Button>
							</div>
							<p className="max-w-[60ch] text-meta text-ink-muted">{t("requestHint")}</p>
						</div>
					) : null}
				</>
			)}
		</ClaimSection>
	);
}
