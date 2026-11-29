"use client";

import { Button, Form, Notice, OtpField, TextField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { authClient } from "~/lib/auth-client";
import { QrCode } from "../qr-code";
import { SecuritySection, useAction, useContinueTo } from "./security-section";

/** Reads the base32 secret out of an otpauth:// URI, for manual entry. */
function secretOf(totpURI: string) {
	try {
		return new URL(totpURI).searchParams.get("secret") ?? "";
	} catch {
		return "";
	}
}

/**
 * The authenticator app: the password first, then the QR code with its manual key, the backup
 * codes, and a first code to confirm. Starting or confirming is the view's next step.
 */
export function TotpSection({ enabled, enrolling }: { enabled: boolean; enrolling: boolean }) {
	const t = useTranslations("auth");
	const continueTo = useContinueTo();
	const router = useRouter();
	const { error, pending, run } = useAction();
	const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
	const [code, setCode] = useState("");
	const [justEnabled, setJustEnabled] = useState(false);

	const onStart = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const password = String(new FormData(event.currentTarget).get("password") ?? "");
		void run(async () => {
			const result = await authClient.twoFactor.enable({ password, issuer: "Apercura" });
			if (result.data && "totpURI" in result.data && result.data.totpURI) {
				setSetup({ totpURI: result.data.totpURI, backupCodes: result.data.backupCodes ?? [] });
			}
			return result;
		});
	};

	const onVerify = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		void run(async () => {
			const result = await authClient.twoFactor.verifyTotp({ code });
			if (!result.error) {
				setSetup(null);
				setJustEnabled(true);
				router.refresh();
			}
			return result;
		});
	};

	const errorNotice = error ? <Notice tone="error" title={t(`errors.${error}`)} /> : null;

	let body: ReactNode;
	if (enabled || justEnabled) {
		body = (
			<Notice tone="success" title={t("security.totp.enabledTitle")}>
				{justEnabled && enrolling ? (
					<Link href={continueTo} className="link">
						{t("security.continue")}
					</Link>
				) : (
					t("security.totp.enabledBody")
				)}
			</Notice>
		);
	} else if (setup) {
		const secret = secretOf(setup.totpURI);
		body = (
			<ol className="flex flex-col gap-8">
				<li className="flex flex-col gap-3">
					<h3 className="type-subtitle text-ink">{t("security.totp.scanHeading")}</h3>
					<p className="text-body text-ink">{t("security.totp.scanLead")}</p>
					<QrCode value={setup.totpURI} label={t("security.totp.qrLabel")} />
					<dl className="flex flex-col gap-1">
						<dt className="font-display text-meta font-semibold text-ink">
							{t("security.totp.manualKey")}
						</dt>
						<dd>
							<code
								data-testid="totp-secret"
								className="block break-all font-body text-lead tracking-[0.08em] text-ink tabular"
							>
								{secret}
							</code>
						</dd>
					</dl>
				</li>
				<li className="flex flex-col gap-3">
					<h3 className="type-subtitle text-ink">{t("security.totp.codesHeading")}</h3>
					<p className="text-body text-ink">{t("security.totp.codesLead")}</p>
					<ol
						aria-label={t("security.totp.codesHeading")}
						className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3"
					>
						{setup.backupCodes.map((backupCode) => (
							<li key={backupCode} className="font-body text-body text-ink tabular">
								{backupCode}
							</li>
						))}
					</ol>
				</li>
				<li className="flex flex-col gap-3">
					<h3 className="type-subtitle text-ink">{t("security.totp.confirmHeading")}</h3>
					{errorNotice}
					<Form onSubmit={onVerify}>
						<OtpField
							name="code"
							label={t("common.totpCode")}
							value={code}
							onChange={setCode}
							isRequired
						/>
						<div>
							<Button
								intent="stamp"
								type="submit"
								isPending={pending}
								pendingLabel={t("common.pending")}
							>
								{t("security.totp.confirm")}
							</Button>
						</div>
					</Form>
				</li>
			</ol>
		);
	} else {
		body = (
			<>
				{errorNotice}
				<Form onSubmit={onStart}>
					<TextField
						name="password"
						type="password"
						label={t("security.totp.password")}
						description={t("security.totp.passwordHint")}
						autoComplete="current-password"
						isRequired
					/>
					<div>
						<Button
							intent="stamp"
							type="submit"
							isPending={pending}
							pendingLabel={t("common.pending")}
						>
							{t("security.totp.start")}
						</Button>
					</div>
				</Form>
			</>
		);
	}

	return (
		<SecuritySection
			id="security-totp"
			title={t("security.totp.heading")}
			lead={t("security.totp.lead")}
		>
			{body}
		</SecuritySection>
	);
}
