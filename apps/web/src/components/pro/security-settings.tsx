"use client";

import { Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DataSection } from "./security/data-section";
import { PasskeySection } from "./security/passkey-section";
import { SessionsSection } from "./security/sessions-section";
import { TotpSection } from "./security/totp-section";

interface SecuritySettingsProps {
	totpEnabled: boolean;
	/** This session proved a second factor (sessions can then be listed and revoked). */
	mfaVerified: boolean;
	/** The account has no second factor yet. */
	enrolling: boolean;
}

/** Second factors (TOTP, passkeys) and open sessions. */
export function SecuritySettings({ totpEnabled, mfaVerified, enrolling }: SecuritySettingsProps) {
	const t = useTranslations("auth");
	// Kept from the first render: after enrolment the page refreshes with
	// `enrolling` false, and the "continue" link must stay.
	const [startedEnrolling] = useState(enrolling);
	return (
		<div className="flex flex-col gap-14">
			{enrolling ? (
				<Notice tone="info" title={t("security.enrolTitle")} role="none">
					{t("security.enrolBody")}
				</Notice>
			) : null}
			<TotpSection enabled={totpEnabled} enrolling={startedEnrolling} />
			<PasskeySection enrolling={startedEnrolling} />
			{mfaVerified ? <SessionsSection /> : null}
			{mfaVerified ? <DataSection /> : null}
		</div>
	);
}
