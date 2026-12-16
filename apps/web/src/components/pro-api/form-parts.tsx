"use client";

import { Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type RefObject, useRef, useState } from "react";
import { AltchaCheck, type AltchaHandle } from "../booking/altcha-check";

type FormError = { message?: string; data?: { code?: string } | null } | null;

/** The sentence above a refused form; what one field refuses is printed under it instead. */
function errorKey(error: FormError) {
	if (!error) return null;
	if (error.data?.code === "TOO_MANY_REQUESTS") return "tooMany" as const;
	if (error.message === "PROOF") return "proof" as const;
	if (error.message === "EMPTY") return "EMPTY" as const;
	return error.data?.code === "BAD_REQUEST" ? ("invalid" as const) : ("generic" as const);
}

/**
 * What both public forms share besides their fields: the proof of work solved before sending, and
 * the honeypot's value.
 */
export function useGuardedForm() {
	const altcha = useRef<AltchaHandle>(null);
	const [website, setWebsite] = useState("");
	const [proofFailed, setProofFailed] = useState(false);
	/** The guards to send with the fields, or null when the proof could not be made. */
	const solve = async () => {
		setProofFailed(false);
		const proof = await altcha.current?.solve();
		if (!proof) {
			setProofFailed(true);
			return null;
		}
		return { altcha: proof, ...(website ? { website } : {}) };
	};
	return { altcha, website, setWebsite, proofFailed, solve, reset: () => altcha.current?.reset() };
}

/** Why the form was refused, above it. */
export function FormFailure({ error, proofFailed }: { error: FormError; proofFailed: boolean }) {
	const t = useTranslations("ProApi.errors");
	const failure = proofFailed ? "proof" : errorKey(error);
	return failure ? <Notice tone="error" title={t(failure)} /> : null;
}

/** The proof of work, and a field hidden from people and assistive technologies that bots fill. */
export function FormGuards({
	altcha,
	website,
	onWebsiteChange,
}: {
	altcha: RefObject<AltchaHandle | null>;
	website: string;
	onWebsiteChange: (value: string) => void;
}) {
	return (
		<>
			<div aria-hidden="true" className="hidden">
				<label>
					Website
					<input
						type="text"
						name="website"
						tabIndex={-1}
						autoComplete="off"
						value={website}
						onChange={(event) => onWebsiteChange(event.target.value)}
					/>
				</label>
			</div>
			<AltchaCheck ref={altcha} source="proApi" />
		</>
	);
}
