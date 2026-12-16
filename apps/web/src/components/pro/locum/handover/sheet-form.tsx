"use client";

import { HANDOVER_LIMITS } from "@apercura/core/locum";
import { Button, Form, Notice, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { PageSection } from "~/components/page-frame";
import { handoverSheetSchema, SECRET_ISSUE, SHEET_TEXTS } from "~/lib/locum-handover-schema";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../../agenda/agenda-shared";
import type { Result } from "../locum-shared";
import { useFocusInvalid } from "../use-focus-invalid";
import { type PracticeHandover, useHandoverError, useHandoverRefresh } from "./handover-shared";

interface Contact {
	key: number;
	role: string;
	phone: string;
}

/**
 * The practice's notes for the locum. What must not be written is said beside every field, and
 * what looks like a code or a password is refused with the reason, here and on the server.
 */
export function SheetForm({
	handover,
	organizationId,
}: {
	handover: PracticeHandover;
	organizationId: string;
}) {
	const t = useTranslations("LocumHandover.sheet");
	const trpc = useTRPC();
	const errorText = useHandoverError();
	const refresh = useHandoverRefresh();
	const save = useMutation(trpc.locumHandover.saveSheet.mutationOptions());
	const { form, focusInvalid } = useFocusInvalid();
	const { sheet } = handover;
	const [texts, setTexts] = useState(
		() =>
			Object.fromEntries(SHEET_TEXTS.map((field) => [field, sheet?.[field] ?? ""])) as Record<
				(typeof SHEET_TEXTS)[number],
				string
			>,
	);
	const nextKey = useRef(sheet?.contacts.length ?? 0);
	const [contacts, setContacts] = useState<Contact[]>(() =>
		(sheet?.contacts ?? []).map((contact, key) => ({ key, ...contact })),
	);
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	const addButton = useRef<HTMLDivElement>(null);

	const parsed = handoverSheetSchema.safeParse({
		...texts,
		contacts: contacts.map(({ role, phone }) => ({ role, phone })),
	});
	/** The sentence of a refused value, or null. */
	const problem = (...path: (string | number)[]): string | null => {
		const issue =
			submitted && !parsed.success
				? parsed.error.issues.find((item) => item.path.join(".") === path.join("."))
				: undefined;
		if (!issue) return null;
		if (issue.message === SECRET_ISSUE) return t("errors.secret");
		const field = path.at(-1);
		if (field === "phone") return t("errors.phone");
		if (field === "role") return t("errors.role", { max: HANDOVER_LIMITS.role });
		return t("errors.text", { max: HANDOVER_LIMITS.text });
	};
	const setContact = (key: number, change: Partial<Contact>) =>
		setContacts((current) =>
			current.map((contact) => (contact.key === key ? { ...contact, ...change } : contact)),
		);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setResult(null);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		save.mutate(
			{ organizationId, engagementId: handover.id, sheet: parsed.data },
			{
				onSuccess: () => {
					setSubmitted(false);
					setResult({ tone: "success", text: t("saved") });
					void refresh();
				},
				onError: (error) => setResult({ tone: "error", text: errorText(error) }),
			},
		);
	};

	return (
		<PageSection
			id="handover-sheet"
			title={t("heading")}
			intro={t("practiceLead", { name: handover.locumName })}
		>
			<Notice tone="info" role="none" title={t("rule.title")}>
				{t("rule.body")}
			</Notice>
			<div ref={form}>
				<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-6">
					{SHEET_TEXTS.map((field) => {
						const wrong = problem(field);
						return (
							<TextAreaField
								key={field}
								label={t(`fields.${field}.label`)}
								// The alarm's own hint already says it, more firmly.
								description={
									field === "alarm"
										? t("fields.alarm.hint")
										: `${t(`fields.${field}.hint`)} ${t("warning")}`
								}
								value={texts[field]}
								onChange={(value) => setTexts((current) => ({ ...current, [field]: value }))}
								maxLength={HANDOVER_LIMITS.text}
								rows={3}
								isInvalid={wrong !== null}
								errorMessage={wrong ?? undefined}
							/>
						);
					})}
					<fieldset className="flex flex-col gap-4">
						<legend className="type-subtitle text-ink">{t("contacts.heading")}</legend>
						<p className="max-w-[65ch] text-meta text-ink-muted">
							{t("contacts.hint", { max: HANDOVER_LIMITS.contacts })} {t("warning")}
						</p>
						{contacts.map((contact, index) => {
							const role = problem("contacts", index, "role");
							const phone = problem("contacts", index, "phone");
							return (
								<fieldset
									key={contact.key}
									className="grid items-start gap-3 sm:grid-cols-[2fr_1fr_auto]"
								>
									<legend className="sr-only">{t("contacts.item", { number: index + 1 })}</legend>
									<TextField
										label={t("contacts.role")}
										value={contact.role}
										onChange={(value) => setContact(contact.key, { role: value })}
										maxLength={HANDOVER_LIMITS.role}
										isInvalid={role !== null}
										errorMessage={role ?? undefined}
									/>
									<TextField
										label={t("contacts.phone")}
										type="tel"
										value={contact.phone}
										onChange={(value) => setContact(contact.key, { phone: value })}
										maxLength={20}
										isInvalid={phone !== null}
										errorMessage={phone ?? undefined}
									/>
									<Button
										intent="ink"
										className="sm:mt-8"
										onPress={() => {
											setContacts((current) => current.filter(({ key }) => key !== contact.key));
											// The button goes with its row: the focus must not go with it.
											requestAnimationFrame(() =>
												addButton.current?.querySelector("button")?.focus(),
											);
										}}
									>
										{t("contacts.remove")}
										<span className="sr-only"> {t("contacts.item", { number: index + 1 })}</span>
									</Button>
								</fieldset>
							);
						})}
						<div ref={addButton}>
							<Button
								intent="ink"
								isDisabled={contacts.length >= HANDOVER_LIMITS.contacts}
								onPress={() => {
									nextKey.current += 1;
									const key = nextKey.current;
									setContacts((current) => [...current, { key, role: "", phone: "" }]);
								}}
							>
								{t("contacts.add")}
							</Button>
						</div>
					</fieldset>
					<div>
						<Button intent="stamp" type="submit" isPending={save.isPending}>
							{t("save")}
						</Button>
					</div>
					<ActionStatus result={result} />
				</Form>
			</div>
		</PageSection>
	);
}
