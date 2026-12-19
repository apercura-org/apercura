"use client";

import {
	ANNOUNCEMENT_KINDS,
	ANNOUNCEMENT_LIMITS,
	type AnnouncementKind,
	announcementLatestEnd,
	announcementPeriodProblem,
} from "@apercura/core/announcements";
import {
	Button,
	Checkbox,
	DatePicker,
	Dialog,
	Form,
	ListBoxItem,
	Notice,
	Radio,
	RadioGroup,
	Select,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { AnnouncementBanner, AnnouncementsSection } from "~/components/practitioner/announcements";
import { parseIsoDate } from "~/lib/agenda-time";
import { announcementSchema } from "~/lib/announcement-schema";
import { useTRPC } from "~/trpc/client";
import { issueKey } from "../editor/editor-section";
import type { AnnouncementsData, EditedAnnouncement } from "./announcements-editor";

/** A ready-made announcement: its words, and how long it is usually shown. */
export type AnnouncementTemplate = {
	id: string;
	label: string;
	kind: AnnouncementKind;
	title: string;
	body: string;
	/** Days it is shown from today; null: as long as allowed. */
	days: number | null;
	pinned: boolean;
};

const NO_TEMPLATE = "none";

const REFUSALS: Record<string, "past" | "tooMany"> = { PAST: "past", TOO_MANY: "tooMany" };

function AnnouncementForm({
	organizationId,
	data,
	templates,
	announcement,
	onSaved,
}: {
	organizationId: string;
	data: AnnouncementsData;
	templates: readonly AnnouncementTemplate[];
	announcement: EditedAnnouncement | null;
	onSaved: () => void;
}) {
	const t = useTranslations("Announcements.editor");
	const tEditor = useTranslations("Editor");
	const trpc = useTRPC();
	const save = useMutation(trpc.announcements.save.mutationOptions());
	const [template, setTemplate] = useState(NO_TEMPLATE);
	const [kind, setKind] = useState<AnnouncementKind>(announcement?.kind ?? "info");
	const [title, setTitle] = useState(announcement?.title ?? "");
	const [body, setBody] = useState(announcement?.body ?? "");
	const [from, setFrom] = useState(() => parseIsoDate(announcement?.startsOn ?? data.today));
	const [until, setUntil] = useState(() => parseIsoDate(announcement?.endsOn ?? data.latestEnd));
	const [pinned, setPinned] = useState(announcement?.pinned ?? false);
	const [issues, setIssues] = useState<{ title?: string; body?: string }>({});
	const [problem, setProblem] = useState<string | null>(null);
	const [refusals, setRefusals] = useState(0);
	const fields = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (refusals > 0) fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [refusals]);

	const applyTemplate = (id: string) => {
		setTemplate(id);
		const chosen = templates.find((item) => item.id === id);
		if (!chosen) return;
		setKind(chosen.kind);
		setTitle(chosen.title);
		setBody(chosen.body);
		setPinned(chosen.pinned);
		const start = parseIsoDate(data.today);
		setFrom(start);
		setUntil(
			chosen.days === null || !start
				? parseIsoDate(data.latestEnd)
				: start.add({ days: chosen.days - 1 }),
		);
		setIssues({});
	};

	const untilFault = () => {
		if (!from || !until) return until ? null : tEditor("issues.required");
		const reason = announcementPeriodProblem(from.toString(), until.toString());
		if (reason === "too_long") return t("tooLong");
		if (reason) return t("order");
		return until.toString() < data.today ? t("past") : null;
	};
	const fromError = refusals > 0 && !from ? tEditor("issues.required") : null;
	const untilError = refusals > 0 ? untilFault() : null;

	const messageOf = (message: string) =>
		message === "link" || message === "markup" ? t(message) : tEditor(issueKey(message) as never);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setProblem(null);
		const values = {
			id: announcement?.id ?? null,
			kind,
			title,
			body,
			startsOn: from?.toString() ?? "",
			endsOn: until?.toString() ?? "",
			pinned,
		};
		const parsed = announcementSchema.safeParse(values);
		const ofField = (name: "title" | "body") => {
			const issue = parsed.error?.issues.find((item) => item.path[0] === name);
			return issue ? messageOf(issue.message) : undefined;
		};
		setIssues({ title: ofField("title"), body: ofField("body") });
		if (!parsed.success || untilFault()) {
			setRefusals((count) => count + 1);
			return;
		}
		save.mutate(
			{ organizationId, ...values },
			{
				onSuccess: onSaved,
				onError: (error) => {
					const refusal = REFUSALS[error.message];
					setProblem(refusal ? t(refusal, { max: data.limit }) : tEditor("failure.generic"));
				},
			},
		);
	};

	const preview = {
		id: "preview",
		kind,
		title: title.trim(),
		body: body.trim(),
		startsOn: from?.toString() ?? data.today,
		endsOn: until?.toString() ?? data.today,
	};
	const previewable =
		preview.title.length > 0 &&
		preview.body.length > 0 &&
		announcementPeriodProblem(preview.startsOn, preview.endsOn) === null;

	return (
		<Form onSubmit={onSubmit} validationBehavior="aria" className="flex flex-col gap-5">
			<p className="max-w-[60ch] text-meta text-ink">{t("rules")}</p>
			<div ref={fields} className="flex flex-col gap-5">
				{announcement === null && templates.length > 0 ? (
					<Select
						label={t("template")}
						description={t("templateHint")}
						selectedKey={template}
						onSelectionChange={(key) => applyTemplate(String(key ?? NO_TEMPLATE))}
					>
						{[
							<ListBoxItem key={NO_TEMPLATE} id={NO_TEMPLATE} textValue={t("templateNone")}>
								{t("templateNone")}
							</ListBoxItem>,
							...templates.map((item) => (
								<ListBoxItem key={item.id} id={item.id} textValue={item.label}>
									{item.label}
								</ListBoxItem>
							)),
						]}
					</Select>
				) : null}
				<RadioGroup
					label={t("kind")}
					value={kind}
					onChange={(value) => setKind(value as AnnouncementKind)}
				>
					{ANNOUNCEMENT_KINDS.map((item) => (
						<Radio key={item} value={item}>
							{t(`kinds.${item}`)}
						</Radio>
					))}
				</RadioGroup>
				<TextField
					label={t("title")}
					value={title}
					onChange={(value) => {
						setIssues((current) => ({ ...current, title: undefined }));
						setTitle(value);
					}}
					isRequired
					maxLength={ANNOUNCEMENT_LIMITS.title}
					isInvalid={issues.title !== undefined}
					errorMessage={issues.title}
				/>
				<TextAreaField
					label={t("body")}
					description={t("bodyHint")}
					value={body}
					onChange={(value) => {
						setIssues((current) => ({ ...current, body: undefined }));
						setBody(value);
					}}
					rows={6}
					isRequired
					maxLength={ANNOUNCEMENT_LIMITS.body}
					isInvalid={issues.body !== undefined}
					errorMessage={issues.body}
				/>
				<div className="grid gap-4 sm:grid-cols-2">
					<DatePicker
						label={t("from")}
						value={from}
						onChange={(date) => {
							setFrom(date);
							if (date && until && until.compare(date) < 0) setUntil(date);
						}}
						isRequired
						isInvalid={fromError !== null}
						errorMessage={fromError ?? undefined}
					/>
					<DatePicker
						label={t("until")}
						description={t("untilHint")}
						value={until}
						onChange={setUntil}
						isRequired
						minValue={from ?? undefined}
						maxValue={
							from ? (parseIsoDate(announcementLatestEnd(from.toString())) ?? undefined) : undefined
						}
						isInvalid={untilError !== null}
						errorMessage={untilError ?? undefined}
					/>
				</div>
				<Checkbox isSelected={pinned} onChange={setPinned}>
					{t("pinned")}
				</Checkbox>
			</div>
			<section aria-labelledby="announcement-preview" className="flex flex-col gap-3">
				<div className="flex flex-col gap-1">
					<h3 id="announcement-preview" className="type-subtitle text-ink">
						{t("preview")}
					</h3>
					<p className="text-meta text-ink-muted">{t("previewHint")}</p>
				</div>
				<div className="rounded-lg border border-rule-soft p-4">
					{!previewable ? (
						<p className="text-meta text-ink-muted">{t("previewEmpty")}</p>
					) : kind === "urgent" ? (
						<AnnouncementBanner announcements={[preview]} reportHref={null} />
					) : (
						<AnnouncementsSection
							announcements={[preview]}
							headingId="announcement-preview-heading"
							reportHref={null}
							level={4}
							headingClassName="type-subtitle text-ink"
						/>
					)}
				</div>
			</section>
			{problem ? <Notice tone="error" title={problem} /> : null}
			<div>
				<Button
					type="submit"
					intent="stamp"
					isPending={save.isPending}
					pendingLabel={tEditor("pending")}
				>
					{t("save")}
				</Button>
			</div>
		</Form>
	);
}

export type OpenAnnouncement = { announcement: EditedAnnouncement | null } | null;

/** Adds an announcement, or changes one. */
export function AnnouncementDialog({
	organizationId,
	data,
	templates,
	open,
	onClose,
	onSaved,
}: {
	organizationId: string;
	data: AnnouncementsData;
	templates: readonly AnnouncementTemplate[];
	/** The announcement to change, none for a new one; null while the dialog is closed. */
	open: OpenAnnouncement;
	onClose: () => void;
	onSaved: () => void;
}) {
	const t = useTranslations("Announcements.editor");
	const tEditor = useTranslations("Editor");
	return (
		<Dialog
			title={t(open?.announcement ? "editTitle" : "add")}
			closeLabel={tEditor("remove.dialog.cancel")}
			isOpen={open !== null}
			onOpenChange={(isOpen) => {
				if (!isOpen) onClose();
			}}
		>
			{open ? (
				<AnnouncementForm
					organizationId={organizationId}
					data={data}
					templates={templates}
					announcement={open.announcement}
					onSaved={onSaved}
				/>
			) : null}
		</Dialog>
	);
}
