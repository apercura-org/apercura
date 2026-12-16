"use client";

import type { ContractProfession } from "@apercura/core/locum/contract";
import { Button, Notice, OtpField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { FieldGroup, TextBox, Tick } from "~/components/locum-contract/fields";
import { authClient } from "~/lib/auth-client";
import { type AuthErrorKey, authErrorKey } from "~/lib/auth-errors";
import { CONTRACT_FIELDS } from "~/lib/locum-contract-fields";
import type { Act, Contract, ContractApi } from "./contract-shared";
import { useFocusInvalid } from "./use-focus-invalid";

/** The second factors the account has, to check one again before signing. */
export interface Factors {
	totp: boolean;
	passkeys: boolean;
}

/**
 * The simple electronic signature: the box ticked, the name typed under the document whose hash
 * the page shows. When the second factor was checked too long ago, it is asked again in place and
 * the signature goes on by itself.
 */
export function SignContract({
	contract,
	profession,
	signerName,
	factors,
	api,
	act,
	pending,
}: {
	contract: Contract;
	profession: ContractProfession;
	signerName: string;
	factors: Factors;
	api: ContractApi;
	act: Act;
	pending: boolean;
}) {
	const t = useTranslations("LocumContract.view.sign");
	const [name, setName] = useState("");
	const [consent, setConsent] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const [stale, setStale] = useState(false);
	const { form, focusInvalid } = useFocusInvalid();

	const sign = async () => {
		const refused = await act(
			() =>
				api.sign({
					contractId: contract.id,
					documentSha256: contract.documentSha256 ?? "",
					name,
					consent: true,
				}),
			t("done"),
		);
		setStale(refused === "MFA_STALE");
	};
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!consent || name.trim() === "") return focusInvalid();
		void sign();
	};

	return (
		<div ref={form} className="flex flex-col gap-6">
			<div className="flex max-w-[65ch] flex-col gap-3 text-body text-ink">
				<p>{t("what")}</p>
				<p>{t("recorded")}</p>
				{profession === "70" ? <p>{t("physio")}</p> : null}
			</div>
			<form noValidate onSubmit={onSubmit}>
				<FieldGroup legend={t("legend")}>
					<Tick
						label={t("consent")}
						error={submitted && !consent ? t("consentMissing") : undefined}
						checked={consent}
						onChange={setConsent}
					/>
					<TextBox
						id="contract-signer"
						label={t("name")}
						hint={t("nameHint", { name: signerName })}
						error={submitted && name.trim() === "" ? t("nameMissing") : undefined}
						autoComplete="name"
						maxLength={CONTRACT_FIELDS.signerName}
						value={name}
						onChange={setName}
					/>
					<p className="max-w-[65ch] break-all text-meta text-ink-muted">
						{t("hash", { hash: contract.documentSha256 ?? "" })}
					</p>
					<div>
						<Button intent="stamp" type="submit" isPending={pending}>
							{t("submit")}
						</Button>
					</div>
				</FieldGroup>
			</form>
			{stale ? <SecondFactor factors={factors} onChecked={sign} /> : null}
		</div>
	);
}

/** One of the account's second factors, checked again without leaving the page. */
function SecondFactor({
	factors,
	onChecked,
}: {
	factors: Factors;
	onChecked: () => Promise<void>;
}) {
	const t = useTranslations("LocumContract.view.factor");
	const tErrors = useTranslations("auth.errors");
	const [code, setCode] = useState("");
	const [error, setError] = useState<AuthErrorKey | null>(null);
	const [pending, setPending] = useState(false);

	const check = async (action: () => Promise<{ error?: unknown } | null | undefined>) => {
		setPending(true);
		setError(null);
		const failure = await action().then(
			(answer) =>
				answer?.error ? authErrorKey(answer.error as { code?: string; status?: number }) : null,
			() => "generic" as const,
		);
		if (failure) setError(failure);
		else await onChecked();
		setPending(false);
	};

	return (
		<section aria-labelledby="contract-factor" className="flex max-w-xl flex-col gap-4">
			<h3 id="contract-factor" className="type-subtitle text-ink">
				{t("heading")}
			</h3>
			<p className="text-body text-ink">{t("lead")}</p>
			{error ? <Notice tone="error">{tErrors(error)}</Notice> : null}
			{factors.totp ? (
				<form
					noValidate
					className="flex flex-col gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						void check(() => authClient.twoFactor.verifyTotp({ code }));
					}}
				>
					<OtpField label={t("code")} value={code} onChange={setCode} isRequired autoFocus />
					<div>
						<Button intent="ink" type="submit" isPending={pending}>
							{t("submit")}
						</Button>
					</div>
				</form>
			) : null}
			{factors.passkeys ? (
				<div>
					<Button
						intent="ink"
						isDisabled={pending}
						onPress={() => void check(async () => (await authClient.signIn.passkey()) ?? null)}
					>
						{t("passkey")}
					</Button>
				</div>
			) : null}
			{factors.totp || factors.passkeys ? null : (
				<p className="text-body text-ink">{t("signInAgain")}</p>
			)}
		</section>
	);
}
