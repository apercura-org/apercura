"use client";

import {
	NEW_PATIENT_ALERT_DEFAULT_RADIUS,
	NEW_PATIENT_ALERT_RADII,
	type NewPatientAlertRadius,
} from "@apercura/core/new-patient-alerts";
import { Button, Form, Notice, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { AltchaCheck, type AltchaHandle } from "./booking/altcha-check";
import { NewPatientAlertRadiusField } from "./new-patient-alert-radius";

function errorKey(error: { message?: string; data?: { code?: string } | null } | null) {
	if (!error) return null;
	if (error.data?.code === "TOO_MANY_REQUESTS") return "tooMany";
	if (error.message === "PROOF_REQUIRED") return "proof";
	if (error.message === "NOT_FOUND") return "notFound";
	if (error.data?.code === "BAD_REQUEST") return "email";
	return "generic";
}

/**
 * Asks to be told when a practitioner of one listing, near one place, takes new patients: an
 * address and a distance, nothing else. The answer is the same for every address; what comes next
 * is in the email.
 */
export function NewPatientAlertForm({
	listingSlug,
	placeId,
}: {
	listingSlug: string;
	placeId: number;
}) {
	const t = useTranslations("NewPatientAlerts.form");
	const locale = useLocale();
	const trpc = useTRPC();
	const altcha = useRef<AltchaHandle>(null);
	const [email, setEmail] = useState("");
	const [radiusKm, setRadiusKm] = useState<NewPatientAlertRadius>(NEW_PATIENT_ALERT_DEFAULT_RADIUS);
	const [website, setWebsite] = useState("");
	const [proofFailed, setProofFailed] = useState(false);
	const ask = useMutation(
		trpc.newPatientAlerts.ask.mutationOptions({ onError: () => altcha.current?.reset() }),
	);

	if (ask.isSuccess) {
		return (
			<Notice tone="success" title={t("doneTitle")} role="status">
				{t("doneBody")}
			</Notice>
		);
	}

	const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setProofFailed(false);
		const proof = await altcha.current?.solve();
		if (!proof) {
			setProofFailed(true);
			return;
		}
		ask.mutate({
			listingSlug,
			placeId,
			radiusKm,
			email,
			locale,
			altcha: proof,
			...(website ? { website } : {}),
		});
	};
	const failure = proofFailed ? "proof" : errorKey(ask.error);
	return (
		<Form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
			{failure && failure !== "email" ? (
				<Notice tone="error" title={t(`errors.${failure}`)} />
			) : null}
			<TextField
				label={t("email")}
				description={t("emailHint")}
				type="email"
				autoComplete="email"
				value={email}
				onChange={(value) => {
					setEmail(value);
					if (ask.isError) ask.reset();
				}}
				maxLength={254}
				isInvalid={failure === "email"}
				errorMessage={failure === "email" ? t("errors.email") : undefined}
				isRequired
			/>
			<NewPatientAlertRadiusField
				label={t("radius")}
				description={t("radiusHint")}
				options={NEW_PATIENT_ALERT_RADII.map((radius) => ({
					value: String(radius),
					label: t("radiusOption", { radius }),
				}))}
				value={String(radiusKm)}
				onChange={(value) =>
					setRadiusKm(
						NEW_PATIENT_ALERT_RADII.find((radius) => String(radius) === value) ??
							NEW_PATIENT_ALERT_DEFAULT_RADIUS,
					)
				}
			/>
			{/* Honeypot: hidden from people and assistive technologies, filled by naive bots. */}
			<div aria-hidden="true" className="hidden">
				<label>
					Website
					<input
						type="text"
						name="website"
						tabIndex={-1}
						autoComplete="off"
						value={website}
						onChange={(event) => setWebsite(event.target.value)}
					/>
				</label>
			</div>
			<AltchaCheck ref={altcha} source="practitionerContact" />
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("privacy")}</p>
			<div>
				<Button intent="stamp" type="submit" isPending={ask.isPending} pendingLabel={t("pending")}>
					{t("submit")}
				</Button>
			</div>
		</Form>
	);
}
