"use client";

import { Button, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { getPathname, useRouter } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { authClient } from "~/lib/auth-client";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ClaimDocuments } from "./claim/claim-documents";
import { ClaimLetter, type LetterData } from "./claim/claim-letter";
import { CheckBadge, ClaimSection, errorKeys } from "./claim/claim-section";
import { ClaimStatus } from "./claim/claim-status";
import { ClaimWithdraw } from "./claim/claim-withdraw";

type ClaimData = inferRouterOutputs<AppRouter>["claims"]["get"];
/**
 * The claimant's side of a claim: Pro Santé Connect, the registry email link, a code sent by post,
 * or documents plus the registry phone callback, then the review.
 */
export function ClaimWorkspace({
	data,
	letter,
	pscOutcome,
	locale,
}: {
	data: ClaimData;
	/** The proof by post (FEATURE_CLAIM_BY_POST); null where it does not exist. */
	letter: LetterData | null;
	pscOutcome: "verified" | "passed" | "mismatch" | "linkedElsewhere" | "error" | null;
	locale: Locale;
}) {
	const t = useTranslations("Claim");
	const router = useRouter();
	const trpc = useTRPC();
	const { claim, checks } = data;
	const live = claim.status === "open" || claim.status === "in_review";
	const [error, setError] = useState<string | null>(null);
	const [code, setCode] = useState<string | null>(null);
	const [pscPending, setPscPending] = useState(false);

	const onError = (cause: { message?: string; data?: { code?: string } | null }) => {
		const key = cause.data?.code === "TOO_MANY_REQUESTS" ? "TOO_MANY" : (cause.message ?? "");
		setError(errorKeys.has(key) || key === "TOO_MANY" ? key : "generic");
	};
	const refresh = () => {
		setError(null);
		router.refresh();
	};
	const sendEmail = useMutation(
		trpc.claims.sendRegistryEmail.mutationOptions({ onSuccess: refresh, onError }),
	);
	const phoneCode = useMutation(
		trpc.claims.phoneCode.mutationOptions({
			onSuccess: (result) => {
				setCode(result.code);
				setError(null);
				// The check is now pending: refresh its badge (the code stays in local state).
				router.refresh();
			},
			onError,
		}),
	);
	const submit = useMutation(trpc.claims.submit.mutationOptions({ onSuccess: refresh, onError }));
	const withdraw = useMutation(
		trpc.claims.withdraw.mutationOptions({ onSuccess: refresh, onError }),
	);

	const claimPath = getPathname({
		href: { pathname: "/pro/revendiquer/[id]", params: { id: claim.id } },
		locale,
	});

	const startPsc = async () => {
		setPscPending(true);
		setError(null);
		const result = await authClient.linkSocial({
			provider: "psc" as never,
			callbackURL: `/api/pro/claims/${claim.id}/psc?locale=${locale}`,
			errorCallbackURL: `${claimPath}?psc=error`,
		});
		if (result.error) {
			setPscPending(false);
			setError("generic");
		}
	};

	const has = (method: string) => data.methods.includes(method as never);
	// Listed where the policy puts it: a practitioner's proof on its own, a structure's other proof.
	const byPost =
		live && letter && (letter.address || letter.letter) ? (
			<ClaimLetter
				claimId={claim.id}
				data={letter}
				status={checks.letter}
				isStructure={data.isStructure}
			/>
		) : null;
	const errorNotice = error ? <Notice tone="error" title={t(`errors.${error}` as never)} /> : null;

	return (
		<div className="flex flex-col gap-12">
			<ClaimStatus data={data} />
			{/* A verified outcome is the verified status below: say it once. Only a claim whose
			    market accepts Pro Santé Connect has an outcome of it to tell. */}
			{pscOutcome && pscOutcome !== "verified" && has("psc") ? (
				<Notice
					tone={pscOutcome === "passed" ? "success" : "error"}
					title={t(`psc.outcome.${pscOutcome}`)}
				/>
			) : null}
			{errorNotice}

			{live && has("psc") ? (
				<ClaimSection
					id="claim-psc"
					title={t("methods.psc.title")}
					status={<CheckBadge status={checks.psc} />}
					lead={t("methods.psc.lead")}
				>
					{checks.psc === "passed" ? (
						<p className="text-body text-ink">{t("methods.psc.done")}</p>
					) : (
						<div className="flex flex-col gap-3">
							<div>
								<Button
									intent={data.canSubmit ? "ink" : "stamp"}
									size="lg"
									isPending={pscPending}
									pendingLabel={t("pending")}
									onPress={() => void startPsc()}
								>
									{t("methods.psc.action")}
								</Button>
							</div>
							<p className="text-meta text-ink-muted">{t("methods.psc.hint")}</p>
						</div>
					)}
				</ClaimSection>
			) : null}

			{live && has("registry_email") ? (
				<ClaimSection
					id="claim-email"
					title={t("methods.registry_email.title")}
					status={<CheckBadge status={checks.registry_email} />}
					lead={t("methods.registry_email.lead", { email: data.registryEmails.join(", ") })}
				>
					{checks.registry_email === "passed" ? (
						<p className="text-body text-ink">{t("methods.registry_email.done")}</p>
					) : (
						<div className="flex flex-col gap-3">
							{checks.registry_email === "pending" ? (
								<Notice tone="info" title={t("methods.registry_email.sent")} role="status" />
							) : null}
							<div>
								<Button
									intent={has("psc") || data.canSubmit ? "ink" : "stamp"}
									isPending={sendEmail.isPending}
									pendingLabel={t("pending")}
									onPress={() => sendEmail.mutate({ claimId: claim.id })}
								>
									{checks.registry_email === "pending"
										? t("methods.registry_email.resend")
										: t("methods.registry_email.action")}
								</Button>
							</div>
						</div>
					)}
				</ClaimSection>
			) : null}

			{data.isStructure ? null : byPost}

			{live && has("document") ? <ClaimDocuments data={data} onError={setError} /> : null}

			{live && has("phone_callback") ? (
				<ClaimSection
					id="claim-phone"
					title={t("methods.phone_callback.title")}
					status={<CheckBadge status={checks.phone_callback} />}
					lead={t(data.isStructure ? "structure.phoneLead" : "methods.phone_callback.lead", {
						phone: data.registryPhones.join(", "),
					})}
				>
					{checks.phone_callback === "passed" ? (
						<p className="text-body text-ink">{t("methods.phone_callback.done")}</p>
					) : code ? (
						<div className="flex flex-col gap-3">
							<p className="type-caption text-ink">{t("methods.phone_callback.codeLabel")}</p>
							<p
								data-testid="callback-code"
								className="w-fit py-2 font-body text-headline font-semibold tracking-[0.25em] text-ink tabular"
							>
								{code}
							</p>
							<p className="text-meta text-ink-muted">{t("methods.phone_callback.codeHint")}</p>
						</div>
					) : (
						<div className="flex flex-col gap-3">
							<div>
								<Button
									intent="ink"
									isPending={phoneCode.isPending}
									pendingLabel={t("pending")}
									onPress={() => phoneCode.mutate({ claimId: claim.id })}
								>
									{checks.phone_callback === "pending"
										? t("methods.phone_callback.newCode")
										: t("methods.phone_callback.action")}
								</Button>
							</div>
							<p className="text-meta text-ink-muted">
								{t(data.isStructure ? "structure.phoneHint" : "methods.phone_callback.hint")}
							</p>
						</div>
					)}
				</ClaimSection>
			) : null}

			{data.isStructure ? byPost : null}

			{claim.status === "open" ? (
				<ClaimSection
					id="claim-review"
					title={t("review.title")}
					lead={t(
						!data.isStructure
							? "review.lead"
							: checks.letter === "passed"
								? "structure.reviewLeadByPost"
								: "structure.reviewLead",
					)}
				>
					<div className="flex flex-wrap items-center gap-4">
						<Button
							intent={data.canSubmit ? "stamp" : "ink"}
							isDisabled={!data.canSubmit}
							isPending={submit.isPending}
							pendingLabel={t("pending")}
							onPress={() => submit.mutate({ claimId: claim.id })}
						>
							{t("review.submit")}
						</Button>
						{data.canSubmit ? null : (
							<p className="text-meta text-ink-muted">{t("review.notYet")}</p>
						)}
					</div>
				</ClaimSection>
			) : null}

			{live ? (
				<ClaimWithdraw
					isPending={withdraw.isPending}
					onWithdraw={() => withdraw.mutate({ claimId: claim.id })}
				/>
			) : null}
		</div>
	);
}
