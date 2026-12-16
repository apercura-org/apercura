"use client";

import { LIMITS } from "@apercura/core";
import { Checkbox, Form, Notice, Switch, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type Dispatch, type FormEvent, type SetStateAction, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { type StructureInput, structureInputSchema } from "~/lib/structure-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EditorLanguages } from "../editor/editor-languages";
import { EditorSaveBar } from "../editor/editor-save-bar";
import { EditorSection, issueKey } from "../editor/editor-section";

type EditorData = inferRouterOutputs<AppRouter>["structures"]["get"];

/**
 * What a structure states on its page: the facts of a practitioner's page that are not a
 * person's, with the same fields and the same checks. Its register's facts are not edited here.
 */
export function StructureEditor({
	organizationId,
	data,
	registerPhone,
}: {
	organizationId: string;
	data: EditorData;
	/** The register's number, as the page prints it, while it has one. */
	registerPhone: string | null;
}) {
	const t = useTranslations("Structures.editor");
	const tEditor = useTranslations("Editor");
	const tProfile = useTranslations("Profile");
	const router = useRouter();
	const trpc = useTRPC();
	const initial = data.content;
	const [bio, setBio] = useState(initial.bio ?? "");
	const [languages, setLanguages] = useState<string[]>(initial.languages);
	const [access, setAccess] = useState(initial.accessibility);
	const [phone, setPhone] = useState(initial.phone ?? "");
	const [website, setWebsite] = useState(initial.website ?? "");
	const [showPhone, setShowPhone] = useState(initial.showPhone);
	const [issues, setIssues] = useState<Record<string, string>>({});
	const [outcome, setOutcome] = useState<"saved" | "invalid" | "generic" | null>(null);
	const save = useMutation(
		trpc.structures.save.mutationOptions({
			onSuccess: () => {
				setOutcome("saved");
				router.refresh();
			},
			onError: () => setOutcome("generic"),
		}),
	);

	const onSave = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const content: StructureInput = {
			bio: bio || null,
			languages: languages as StructureInput["languages"],
			accessibility: access,
			phone: phone || null,
			website: website || null,
			showPhone,
		};
		const parsed = structureInputSchema.safeParse(content);
		setIssues(
			Object.fromEntries(
				(parsed.error?.issues ?? []).map((issue) => [issue.path.join("."), issue.message]),
			),
		);
		setOutcome(parsed.success ? null : "invalid");
		if (parsed.success) save.mutate({ organizationId, content });
	};

	/** The message of a field, cleared as soon as it is edited. */
	const field = (path: string) => {
		const code = issues[path];
		return {
			isInvalid: Boolean(code),
			errorMessage: code
				? code === "phone"
					? tEditor("failure.badPhone")
					: tEditor(issueKey(code) as never)
				: undefined,
		};
	};
	const edit =
		<Value,>(path: string, set: Dispatch<SetStateAction<Value>>) =>
		(value: SetStateAction<Value>) => {
			set(value);
			setOutcome(null);
			setIssues(({ [path]: _edited, ...others }) => others);
		};

	return (
		<Form
			onSubmit={onSave}
			validationBehavior="aria"
			className="flex flex-col gap-10"
			aria-label={tEditor("formLabel")}
		>
			{data.status === "active" ? null : <Notice tone="info" title={t("gone")} role="none" />}
			<EditorSection
				id="structure-presentation"
				title={tEditor("presentation.title")}
				lead={t("presentationLead")}
			>
				<TextAreaField
					label={tEditor("presentation.bio")}
					description={tEditor("presentation.bioHint", { max: LIMITS.bio })}
					value={bio}
					onChange={edit("bio", setBio)}
					maxLength={LIMITS.bio}
					rows={8}
					{...field("bio")}
				/>
			</EditorSection>
			<EditorSection id="structure-contact" title={tEditor("contact.title")}>
				<TextField
					label={t("phone")}
					description={
						registerPhone ? t("phoneHint", { phone: registerPhone }) : t("phoneHintNoRegister")
					}
					type="tel"
					inputMode="tel"
					value={phone}
					onChange={edit("phone", setPhone)}
					maxLength={30}
					{...field("phone")}
				/>
				<Switch isSelected={showPhone} onChange={edit("showPhone", setShowPhone)}>
					{t("showPhone")}
				</Switch>
				<TextField
					label={tEditor("contact.website")}
					description={t("websiteHint")}
					type="url"
					inputMode="url"
					value={website}
					onChange={edit("website", setWebsite)}
					maxLength={LIMITS.website}
					{...field("website")}
				/>
			</EditorSection>
			<EditorSection id="structure-access" title={tEditor("access.title")}>
				<div className="flex flex-col">
					{(["stepFree", "lift", "parking"] as const).map((key) => (
						<Checkbox
							key={key}
							isSelected={access[key] === true}
							onChange={(selected) =>
								edit("accessibility", setAccess)({ ...access, [key]: selected ? true : null })
							}
						>
							{tProfile(`accessibility.${key}`)}
						</Checkbox>
					))}
				</div>
				<TextField
					label={tEditor("access.notes")}
					description={tEditor("access.notesHint")}
					value={access.notes ?? ""}
					onChange={(notes) =>
						edit("accessibility.notes", setAccess)({ ...access, notes: notes || null })
					}
					maxLength={LIMITS.accessibilityNotes}
					{...field("accessibility.notes")}
				/>
			</EditorSection>
			<EditorLanguages
				languages={languages}
				onLanguages={edit("languages", setLanguages)}
				visibility={null}
			/>
			<EditorSaveBar
				failure={outcome === "saved" ? null : outcome}
				saved={outcome === "saved"}
				published
				updatedAt={data.updatedAt}
				isPending={save.isPending}
			/>
		</Form>
	);
}
