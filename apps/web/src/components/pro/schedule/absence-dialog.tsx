"use client";

import { absencePeriodProblem, SCHEDULE_LIMITS } from "@apercura/core/schedule";
import {
	Button,
	Checkbox,
	DatePicker,
	Dialog,
	Form,
	ListBoxItem,
	Notice,
	Select,
	TextField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { parseIsoDate } from "~/lib/agenda-time";
import { absenceSchema } from "~/lib/schedule-schema";
import { useTRPC } from "~/trpc/client";
import { issueKey } from "../editor/editor-section";
import { type ScheduleAbsence, type ScheduleData, usePlaceName } from "./schedule-shared";

const EVERY_PLACE = "every";

const REFUSALS: Record<string, "past" | "overlap" | "tooMany"> = {
	PAST: "past",
	OVERLAP: "overlap",
	TOO_MANY: "tooMany",
};

function AbsenceForm({
	organizationId,
	data,
	absence,
	onSaved,
}: {
	organizationId: string;
	data: ScheduleData;
	absence: ScheduleAbsence | null;
	onSaved: () => void;
}) {
	const t = useTranslations("ScheduleEditor.absences");
	const tHours = useTranslations("ScheduleEditor.hours");
	const tAgenda = useTranslations("ScheduleEditor.agenda");
	const tEditor = useTranslations("Editor");
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const save = useMutation(trpc.schedule.saveAbsence.mutationOptions());
	const [place, setPlace] = useState(() =>
		// A place since left is no longer on the list.
		data.places.some((item) => item.siteId === absence?.siteId)
			? String(absence?.siteId)
			: EVERY_PLACE,
	);
	const [from, setFrom] = useState(() => parseIsoDate(absence?.startsOn ?? data.today));
	const [until, setUntil] = useState(() => parseIsoDate(absence?.endsOn ?? data.today));
	const [note, setNote] = useState(absence?.note ?? "");
	const [noteIssue, setNoteIssue] = useState<string | null>(null);
	const [blocksBooking, setBlocksBooking] = useState(absence?.blocksBooking ?? true);
	const [problem, setProblem] = useState<string | null>(null);
	const [refusals, setRefusals] = useState(0);
	const fields = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (refusals > 0) fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [refusals]);

	const untilFault = () => {
		if (!from || !until) return until ? null : tEditor("issues.required");
		const reason = absencePeriodProblem(from.toString(), until.toString());
		if (reason === "too_long") return t("tooLong", { max: SCHEDULE_LIMITS.absenceDays });
		if (reason) return t("order");
		return until.toString() < data.today ? t("past") : null;
	};
	const fromError = refusals > 0 && !from ? tEditor("issues.required") : null;
	const untilError = refusals > 0 ? untilFault() : null;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setProblem(null);
		const values = {
			id: absence?.id ?? null,
			siteId: place === EVERY_PLACE ? null : Number(place),
			startsOn: from?.toString() ?? "",
			endsOn: until?.toString() ?? "",
			note: note || null,
			blocksBooking,
		};
		const parsed = absenceSchema.safeParse(values);
		const ofNote = parsed.error?.issues.find((issue) => issue.path[0] === "note");
		setNoteIssue(ofNote ? tEditor(issueKey(ofNote.message) as never) : null);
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
					setProblem(refusal ? t(refusal) : tEditor("failure.generic"));
				},
			},
		);
	};

	return (
		<Form onSubmit={onSubmit} validationBehavior="aria" className="flex flex-col gap-5">
			<div ref={fields} className="flex flex-col gap-5">
				{data.places.length > 1 ? (
					<Select
						label={t("place")}
						selectedKey={place}
						onSelectionChange={(key) => setPlace(String(key ?? EVERY_PLACE))}
					>
						{[
							<ListBoxItem key={EVERY_PLACE} id={EVERY_PLACE} textValue={t("everyPlace")}>
								{t("everyPlace")}
							</ListBoxItem>,
							...data.places.map((item) => (
								<ListBoxItem key={item.siteId} id={String(item.siteId)} textValue={placeName(item)}>
									{placeName(item)}
								</ListBoxItem>
							)),
						]}
					</Select>
				) : null}
				<div className="grid gap-4 sm:grid-cols-2">
					<DatePicker
						label={t("from")}
						value={from}
						onChange={(date) => {
							setFrom(date);
							// A single day is the shortest absence: the last day follows the first one.
							if (date && until && until.compare(date) < 0) setUntil(date);
						}}
						isRequired
						isInvalid={fromError !== null}
						errorMessage={fromError ?? undefined}
					/>
					<DatePicker
						label={t("until")}
						value={until}
						onChange={setUntil}
						isRequired
						minValue={from ?? undefined}
						isInvalid={untilError !== null}
						errorMessage={untilError ?? undefined}
					/>
				</div>
				<TextField
					label={tHours("note")}
					value={note}
					onChange={(value) => {
						setNoteIssue(null);
						setNote(value);
					}}
					maxLength={SCHEDULE_LIMITS.note}
					isInvalid={noteIssue !== null}
					errorMessage={noteIssue ?? undefined}
				/>
				{data.hasAgenda ? (
					<Checkbox isSelected={blocksBooking} onChange={setBlocksBooking}>
						{tAgenda("blocks")}
					</Checkbox>
				) : null}
			</div>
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

export type OpenAbsence = { absence: ScheduleAbsence | null } | null;

/** Adds an absence, or changes one. */
export function AbsenceDialog({
	organizationId,
	data,
	open,
	onClose,
	onSaved,
}: {
	organizationId: string;
	data: ScheduleData;
	/** The absence to change, none for a new one; null while the dialog is closed. */
	open: OpenAbsence;
	onClose: () => void;
	onSaved: () => void;
}) {
	const t = useTranslations("ScheduleEditor.absences");
	const tEditor = useTranslations("Editor");
	return (
		<Dialog
			title={t(open?.absence ? "editTitle" : "add")}
			closeLabel={tEditor("remove.dialog.cancel")}
			isOpen={open !== null}
			onOpenChange={(isOpen) => {
				if (!isOpen) onClose();
			}}
		>
			{open ? (
				<AbsenceForm
					organizationId={organizationId}
					data={data}
					absence={open.absence}
					onSaved={onSaved}
				/>
			) : null}
		</Dialog>
	);
}
