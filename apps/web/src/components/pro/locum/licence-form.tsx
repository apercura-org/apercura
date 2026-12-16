"use client";

import {
	STUDENT_PROFESSIONS,
	type StudentProfession,
	studentsMayReplace,
} from "@apercura/core/locum";
import {
	Button,
	DatePicker,
	FieldDescription,
	FieldError,
	FileTrigger,
	Form,
	ListBoxItem,
	Notice,
	Select,
	TextField,
} from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { parseIsoDate } from "~/lib/agenda-time";
import { LICENCE_FIELDS, licenceRequestSchema } from "~/lib/locum-licence-schema";
import type { MyLicences } from "~/server/locum/licences";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError } from "./locum-shared";
import { useFocusInvalid } from "./use-focus-invalid";

interface Option {
	value: string;
	label: string;
}

/**
 * A student's licence request: the facts printed on the licence, and the licence itself. The
 * professions that only a registered colleague may replace in read why instead of the form.
 */
export function LicenceForm({
	professions,
	listings,
	councils,
	registeredOnly,
	today,
	initial,
}: {
	professions: readonly Option[];
	/** The specialties of doctors; one listing for each of the two others. */
	listings: Readonly<Record<StudentProfession, readonly Option[]>>;
	councils: readonly Option[];
	/** By profession: the rule that names a registered colleague, and its articles. */
	registeredOnly: Readonly<Record<string, { text: string; source: string }>>;
	/** Today where the councils are. */
	today: string;
	/** The licence to renew, or the one that was refused: what it said is not typed twice. */
	initial: MyLicences["approved"];
}) {
	const t = useTranslations("Locum.licence.form");
	const errorText = useLocumError();
	const router = useRouter();
	const { form, focusInvalid } = useFocusInvalid();
	const fileLabel = useId();
	const fileHint = useId();
	const fileError = useId();
	const [firstName, setFirstName] = useState(initial?.firstName ?? "");
	const [lastName, setLastName] = useState(initial?.lastName ?? "");
	const [profession, setProfession] = useState<string | null>(initial?.professionCode ?? null);
	const [listing, setListing] = useState<string | null>(initial?.listingSlug ?? null);
	const [council, setCouncil] = useState<string | null>(initial?.councilCode ?? null);
	const [expiresOn, setExpiresOn] = useState<string | null>(null);
	const [rpps, setRpps] = useState(initial?.rpps ?? "");
	const [file, setFile] = useState<File | null>(null);
	const [submitted, setSubmitted] = useState(false);
	const [sending, setSending] = useState(false);
	const [result, setResult] = useState<Result>(null);

	const choices =
		STUDENT_PROFESSIONS.find((code) => code === profession) === undefined
			? []
			: listings[profession as StudentProfession];
	const listingSlug = choices.length === 1 ? choices[0]?.value : listing;
	const parsed = licenceRequestSchema.safeParse({
		firstName,
		lastName,
		professionCode: profession,
		listingSlug,
		councilCode: council,
		expiresOn,
		rpps: rpps.trim() || null,
	});
	const invalid = new Set(parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]));
	const wrong = (field: string) => submitted && invalid.has(field);
	const refused = profession !== null && !studentsMayReplace(profession);
	const rule = profession === null ? undefined : registeredOnly[profession];
	const first = parseIsoDate(today);

	const send = async (data: typeof parsed.data, document: File) => {
		const body = new FormData();
		for (const [name, value] of Object.entries(data ?? {})) {
			if (value !== null) body.set(name, value);
		}
		body.set("file", document);
		const response = await fetch("/api/pro/locum/licence", { method: "POST", body });
		if (response.ok) return null;
		const { error } = (await response.json().catch(() => ({}))) as { error?: string };
		return errorText({ message: error === "INVALID" ? "LICENCE_INVALID" : (error ?? "") });
	};

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setResult(null);
		if (!parsed.success || !file) {
			focusInvalid();
			return;
		}
		setSending(true);
		send(parsed.data, file)
			.catch(() => errorText(null))
			.then((error) => {
				setSending(false);
				if (error) {
					setResult({ tone: "error", text: error });
					return;
				}
				// The form leaves the page: the state of the request, above, is announced instead.
				document.getElementById("main")?.focus();
				router.refresh();
			});
	};

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-6">
				<Select
					label={t("profession")}
					placeholder={t("choose")}
					selectedKey={profession}
					onSelectionChange={(key) => {
						setProfession(key === null ? null : String(key));
						setListing(null);
					}}
					isRequired
					isInvalid={wrong("professionCode") && !refused}
					errorMessage={t("professionInvalid")}
				>
					{professions.map((item) => (
						<ListBoxItem key={item.value} id={item.value}>
							{item.label}
						</ListBoxItem>
					))}
				</Select>
				{refused ? (
					<Notice title={t("registeredOnly")}>
						{rule ? (
							<>
								<p>{rule.text}</p>
								<p className="text-meta text-ink-muted">{rule.source}</p>
							</>
						) : null}
					</Notice>
				) : (
					<>
						{choices.length > 1 ? (
							<Select
								label={t("specialty")}
								placeholder={t("choose")}
								description={t("specialtyHint")}
								selectedKey={listing}
								onSelectionChange={(key) => setListing(key === null ? null : String(key))}
								isRequired
								isInvalid={wrong("listingSlug")}
								errorMessage={t("specialtyInvalid")}
							>
								{choices.map((item) => (
									<ListBoxItem key={item.value} id={item.value}>
										{item.label}
									</ListBoxItem>
								))}
							</Select>
						) : null}
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField
								label={t("firstName")}
								value={firstName}
								onChange={setFirstName}
								autoComplete="given-name"
								maxLength={LICENCE_FIELDS.name}
								isRequired
								isInvalid={wrong("firstName")}
								errorMessage={t("nameInvalid")}
							/>
							<TextField
								label={t("lastName")}
								value={lastName}
								onChange={setLastName}
								autoComplete="family-name"
								maxLength={LICENCE_FIELDS.name}
								isRequired
								isInvalid={wrong("lastName")}
								errorMessage={t("nameInvalid")}
							/>
							<Select
								label={t("council")}
								placeholder={t("choose")}
								description={t("councilHint")}
								selectedKey={council}
								onSelectionChange={(key) => setCouncil(key === null ? null : String(key))}
								isRequired
								isInvalid={wrong("councilCode")}
								errorMessage={t("councilInvalid")}
							>
								{councils.map((item) => (
									<ListBoxItem key={item.value} id={item.value}>
										{item.label}
									</ListBoxItem>
								))}
							</Select>
							<DatePicker
								label={t("expiresOn")}
								description={t("expiresOnHint")}
								onChange={(date) => setExpiresOn(date?.toString() ?? null)}
								minValue={first ?? undefined}
								maxValue={first?.add({ years: LICENCE_FIELDS.yearsAhead })}
								isRequired
								isInvalid={wrong("expiresOn")}
								errorMessage={t("expiresOnInvalid")}
							/>
							<TextField
								label={t("rpps")}
								description={t("rppsHint")}
								value={rpps}
								onChange={setRpps}
								inputMode="numeric"
								maxLength={20}
								isInvalid={wrong("rpps")}
								errorMessage={t("rppsInvalid")}
							/>
						</div>
						{/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be described by its error. */}
						<div
							role="group"
							aria-labelledby={fileLabel}
							aria-describedby={submitted && !file ? `${fileError} ${fileHint}` : fileHint}
							data-invalid={(submitted && !file) || undefined}
							tabIndex={-1}
							className="flex flex-col gap-2 rounded-field"
						>
							<span id={fileLabel} className="text-meta font-semibold text-ink">
								{t("file")}
							</span>
							<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
								<FileTrigger
									acceptedFileTypes={["application/pdf", "image/jpeg", "image/png", "image/webp"]}
									onSelect={(files) => setFile(files?.[0] ?? null)}
								>
									{file ? t("fileChange") : t("fileChoose")}
								</FileTrigger>
								<span aria-live="polite" className="min-w-0 break-all text-body text-ink">
									{file?.name}
								</span>
							</div>
							<FieldDescription id={fileHint}>{t("fileHint")}</FieldDescription>
							<FieldError id={fileError}>{submitted && !file ? t("fileInvalid") : null}</FieldError>
						</div>
						<div className="flex flex-col gap-4">
							<div>
								<Button
									intent="stamp"
									type="submit"
									isPending={sending}
									pendingLabel={t("sending")}
								>
									{t("submit")}
								</Button>
							</div>
							<ActionStatus result={result} />
						</div>
					</>
				)}
			</Form>
		</div>
	);
}
