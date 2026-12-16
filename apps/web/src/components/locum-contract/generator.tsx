"use client";

import { isValidRpps } from "@apercura/core";
import type { LocumDay } from "@apercura/core/locum";
import { CONTRACT_PROFESSIONS, type ContractProfession } from "@apercura/core/locum/contract";
import { buttonClass } from "@apercura/ui";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { CONTRACT_FIELDS, licenceEndsBefore, mayBeStudent } from "~/lib/locum-contract-fields";
import type { AltchaHandle } from "../booking/altcha-check";
import { DaysField } from "./days-field";
import { FieldGroup, SelectBox, TextBox } from "./fields";
import { TermsFields, useProblemText } from "./terms-fields";
import { type Problem, readTerms, termsValues, textProblem } from "./terms-values";

const Proof = dynamic(() => import("./proof"), { ssr: false });

const PERSON_FIELDS = ["name", "rpps", "address", "council"] as const;
type PersonField = (typeof PERSON_FIELDS)[number];
type PersonValues = Record<PersonField, string>;
const NOBODY: PersonValues = { name: "", rpps: "", address: "", council: "" };
const SIDES = ["replaced", "locum"] as const;

/** Answers of the route that have their own sentence. */
const FAILURES = { INVALID: "invalid", PROOF: "proof", TOO_MANY_REQUESTS: "tooMany" } as const;
type Outcome = "done" | "generic" | (typeof FAILURES)[keyof typeof FAILURES];

/**
 * A person is optional, and so is each of their facts: what is blank is printed "À compléter". A
 * number typed must be one.
 */
function personProblem(field: PersonField, value: string): Problem | null {
	if (field === "rpps") return value.trim() === "" || isValidRpps(value.trim()) ? null : "invalid";
	return textProblem(value, false);
}

/** Hands the file to the browser, as a click on a download link would. */
function download(file: Blob) {
	const href = URL.createObjectURL(file);
	const link = document.createElement("a");
	link.href = href;
	link.download = "contrat-de-remplacement.pdf";
	link.click();
	URL.revokeObjectURL(href);
}

/**
 * The public generator of replacement contracts: the form is sent once, the PDF comes back, and
 * nothing is kept on either side. A profession without a contract of ours (dentists) shows why.
 */
export function ContractGenerator({
	dentists,
}: {
	/** Shown instead of the form for dentists, rendered on the server. */
	dentists: ReactNode;
}) {
	const t = useTranslations("LocumContract.generator");
	const tForm = useTranslations("LocumContract.form");
	const problemText = useProblemText();
	const id = useId();
	const form = useRef<HTMLFormElement>(null);
	const altcha = useRef<AltchaHandle>(null);
	const status = useRef<HTMLParagraphElement>(null);
	const [profession, setProfession] = useState<ContractProfession | "40">("10");
	const [people, setPeople] = useState({ replaced: NOBODY, locum: NOBODY });
	const [place, setPlace] = useState("");
	const [days, setDays] = useState<LocumDay[]>([]);
	const [quality, setQuality] = useState<"registered" | "student">("registered");
	const [licenceUntil, setLicenceUntil] = useState("");
	const [terms, setTerms] = useState(() => termsValues({}));
	const [attempt, setAttempt] = useState(0);
	const [used, setUsed] = useState(false);
	const [pending, setPending] = useState(false);
	const [outcome, setOutcome] = useState<Outcome | null>(null);

	const read = profession === "40" ? null : readTerms(profession, terms);
	const placeProblem = textProblem(place);
	const student = profession !== "40" && mayBeStudent(profession) && quality === "student";
	const licenceShort = student && licenceEndsBefore(licenceUntil, days);
	const shown = (problem: Problem | null | undefined) =>
		attempt > 0 ? problemText(problem) : undefined;
	const valid =
		read?.terms &&
		!placeProblem &&
		!licenceShort &&
		days.length > 0 &&
		SIDES.every((side) =>
			PERSON_FIELDS.every((field) => !personProblem(field, people[side][field])),
		);

	// Each refused submit moves the focus to the first field to correct.
	useEffect(() => {
		if (attempt > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [attempt]);

	// What came of it is read first, once it is on the page.
	useEffect(() => {
		if (outcome) status.current?.focus();
	}, [outcome]);

	const send = async (): Promise<Outcome> => {
		const proof = await altcha.current?.solve();
		if (!proof) return "proof";
		const response = await fetch("/api/locum/contract", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				contract: {
					profession,
					replaced: people.replaced,
					locum: student ? { ...people.locum, licenceUntil } : people.locum,
					place,
					days,
					terms: read?.terms,
				},
				altcha: proof,
			}),
		});
		altcha.current?.reset();
		if (response.ok) {
			download(await response.blob());
			return "done";
		}
		const { error } = (await response.json()) as { error?: string };
		return Object.hasOwn(FAILURES, error ?? "")
			? FAILURES[error as keyof typeof FAILURES]
			: "generic";
	};
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setOutcome(null);
		if (!valid) {
			setAttempt((count) => count + 1);
			return;
		}
		setPending(true);
		setOutcome(await send().catch(() => "generic" as const));
		setPending(false);
	};

	return (
		// `dialog`: a submit before this island is hydrated does nothing rather than reload.
		<form
			ref={form}
			method="dialog"
			noValidate
			onSubmit={submit}
			onFocus={() => setUsed(true)}
			className="flex flex-col gap-12"
		>
			<SelectBox
				id={`${id}-profession`}
				label={t("profession")}
				value={profession}
				onChange={setProfession}
				options={[...CONTRACT_PROFESSIONS, "40" as const].map((value) => ({
					value,
					label: t(`professions.${value}`),
				}))}
			/>
			{profession === "40" || !read ? (
				dentists
			) : (
				<>
					{SIDES.map((side) => (
						<FieldGroup key={side} legend={t(side)} hint={t("personHint")}>
							{side === "locum" && mayBeStudent(profession) ? (
								<SelectBox
									id={`${id}-quality`}
									label={t("quality")}
									value={quality}
									onChange={setQuality}
									options={(["registered", "student"] as const).map((value) => ({
										value,
										label: t(`qualities.${value}`),
									}))}
								/>
							) : null}
							{PERSON_FIELDS.map((field) => (
								<TextBox
									key={field}
									id={`${id}-${side}-${field}`}
									label={t(
										side === "locum" && student && field !== "name"
											? `student.${field}`
											: `person.${field}`,
									)}
									hint={field === "council" ? tForm("councilHint") : undefined}
									error={shown(personProblem(field, people[side][field]))}
									inputMode={field === "rpps" ? "numeric" : undefined}
									maxLength={field === "rpps" ? 11 : CONTRACT_FIELDS[field]}
									value={people[side][field]}
									onChange={(value) =>
										setPeople({ ...people, [side]: { ...people[side], [field]: value } })
									}
								/>
							))}
							{side === "locum" && student ? (
								<TextBox
									id={`${id}-licence`}
									label={t("student.until")}
									hint={t("student.untilHint")}
									error={attempt > 0 && licenceShort ? t("student.untilShort") : undefined}
									type="date"
									className="w-56"
									value={licenceUntil}
									onChange={setLicenceUntil}
								/>
							) : null}
						</FieldGroup>
					))}
					<FieldGroup legend={t("daysLegend")}>
						<TextBox
							id={`${id}-place`}
							label={t("place")}
							hint={t("placeHint")}
							error={shown(placeProblem)}
							maxLength={CONTRACT_FIELDS.address}
							value={place}
							onChange={setPlace}
						/>
						<DaysField
							days={days}
							onChange={setDays}
							error={attempt > 0 ? t("daysMissing") : undefined}
						/>
					</FieldGroup>
					<TermsFields
						profession={profession}
						values={terms}
						problems={attempt > 0 ? read.problems : {}}
						onChange={(change) => setTerms({ ...terms, ...change })}
					/>
					<div className="flex max-w-xl flex-col gap-4">
						<p className="text-meta text-ink-muted">{t("privacy")}</p>
						{used ? <Proof ref={altcha} /> : null}
						<div>
							<button
								type="submit"
								className={buttonClass("stamp", "lg")}
								aria-disabled={pending || undefined}
							>
								{pending ? t("pending") : t("submit")}
							</button>
						</div>
						<div aria-live="polite" className="min-h-12">
							{outcome ? (
								<p
									ref={status}
									tabIndex={-1}
									className={`text-body outline-none ${outcome === "done" ? "text-ink" : "font-semibold text-error"}`}
								>
									{t(`outcome.${outcome}`)}
								</p>
							) : null}
						</div>
					</div>
				</>
			)}
		</form>
	);
}
