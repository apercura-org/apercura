"use client";

import { SCHEDULE_LIMITS } from "@apercura/core/schedule";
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
	TimeField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { parseIsoDate } from "~/lib/agenda-time";
import { hoursExceptionSchema } from "~/lib/schedule-schema";
import { civilDateText, rangeText } from "~/lib/schedule-text";
import { useTRPC } from "~/trpc/client";
import { issueKey } from "../editor/editor-section";
import { type SaveResult, SaveStatus } from "../save-status";
import { dayFault, type EditedRange, editedRanges, rangeOf, suggestedRange } from "./edited-week";
import { KindSelect } from "./hours-editor";
import { type ScheduleData, type SchedulePlace, usePlaceName } from "./schedule-shared";

type ScheduleException = SchedulePlace["exceptions"][number];
type OpenException = { exception: (ScheduleException & { siteId: number }) | null } | null;

const REFUSALS: Record<string, "past" | "tooFar" | "overlap" | "tooMany"> = {
	PAST: "past",
	TOO_FAR: "tooFar",
	OVERLAP: "overlap",
	TOO_MANY: "tooMany",
};

/** The special hours to come at every place, soonest first, then a button to add some. */
export function ExceptionsEditor({
	organizationId,
	data,
}: {
	organizationId: string;
	data: ScheduleData;
}) {
	const t = useTranslations("ScheduleEditor.exceptions");
	const tEditor = useTranslations("Editor");
	const tSchedule = useTranslations("Schedule");
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const remove = useMutation(trpc.schedule.deleteException.mutationOptions());
	const [open, setOpen] = useState<OpenException>(null);
	const [result, setResult] = useState<SaveResult>(null);
	const addButton = useRef<HTMLButtonElement>(null);
	const exceptions = data.places
		.flatMap((place) => place.exceptions.map((exception) => ({ ...exception, place })))
		.sort((a, b) => a.day.localeCompare(b.day) || a.place.siteId - b.place.siteId);

	const onDelete = (id: number) => {
		setResult(null);
		remove.mutate(
			{ organizationId, id },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("deleted") });
					addButton.current?.focus();
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tEditor("failure.generic") }),
			},
		);
	};

	return (
		<>
			{exceptions.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{exceptions.map(({ place, ...exception }) => {
						const day = civilDateText(exception.day, locale);
						return (
							<li
								key={exception.id}
								className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"
							>
								<div className="flex min-w-0 max-w-[60ch] flex-col gap-1">
									<p className="font-display text-body font-semibold text-ink">{day}</p>
									{data.places.length > 1 ? (
										<p className="text-meta text-ink-muted">{placeName(place)}</p>
									) : null}
									<p className="text-meta text-ink tabular">
										{exception.ranges.length === 0
											? t("closed")
											: exception.ranges
													.map(
														(range) =>
															`${rangeText(range, locale)}${
																range.kind ? ` (${tSchedule(`kind.${range.kind}`)})` : ""
															}`,
													)
													.join(", ")}
									</p>
									{exception.note ? <p className="text-meta text-ink">{exception.note}</p> : null}
								</div>
								<div className="-ms-3 flex flex-wrap gap-x-1">
									<Button
										intent="quiet"
										aria-label={`${t("edit")}, ${day}`}
										aria-haspopup="dialog"
										onPress={() => {
											setResult(null);
											setOpen({ exception: { ...exception, siteId: place.siteId } });
										}}
									>
										{t("edit")}
									</Button>
									<Button
										intent="quiet"
										aria-label={`${t("delete")}, ${day}`}
										isPending={remove.isPending && remove.variables?.id === exception.id}
										pendingLabel={tEditor("pending")}
										onPress={() => onDelete(exception.id)}
									>
										{t("delete")}
									</Button>
								</div>
							</li>
						);
					})}
				</ul>
			)}
			<div>
				<Button
					ref={addButton}
					intent="ink"
					aria-haspopup="dialog"
					onPress={() => {
						setResult(null);
						setOpen({ exception: null });
					}}
				>
					{t("add")}
				</Button>
			</div>
			<SaveStatus result={result} />
			<Dialog
				title={t(open?.exception ? "editTitle" : "add")}
				closeLabel={tEditor("remove.dialog.cancel")}
				isOpen={open !== null}
				onOpenChange={(isOpen) => {
					if (!isOpen) setOpen(null);
				}}
			>
				{open ? (
					<ExceptionForm
						organizationId={organizationId}
						data={data}
						exception={open.exception}
						onSaved={() => {
							setOpen(null);
							setResult({ tone: "success", text: t("saved") });
							router.refresh();
						}}
					/>
				) : null}
			</Dialog>
		</>
	);
}

function ExceptionForm({
	organizationId,
	data,
	exception,
	onSaved,
}: {
	organizationId: string;
	data: ScheduleData;
	exception: (ScheduleException & { siteId: number }) | null;
	onSaved: () => void;
}) {
	const t = useTranslations("ScheduleEditor.exceptions");
	const tHours = useTranslations("ScheduleEditor.hours");
	const tAgenda = useTranslations("ScheduleEditor.agenda");
	const tEditor = useTranslations("Editor");
	const locale = useLocale();
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const save = useMutation(trpc.schedule.saveException.mutationOptions());
	const [siteId, setSiteId] = useState(() =>
		data.places.some((item) => item.siteId === exception?.siteId)
			? (exception?.siteId as number)
			: (data.places[0]?.siteId ?? 0),
	);
	const place = data.places.find((item) => item.siteId === siteId);
	const today = place?.today ?? data.today;
	const [day, setDay] = useState(() => parseIsoDate(exception?.day ?? today));
	const [closed, setClosed] = useState(() => (exception ? exception.ranges.length === 0 : false));
	const [ranges, setRanges] = useState<EditedRange[]>(() =>
		exception && exception.ranges.length > 0
			? editedRanges(exception.ranges, "exception")
			: [suggestedRange([])],
	);
	const [note, setNote] = useState(exception?.note ?? "");
	const [noteIssue, setNoteIssue] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const [refusals, setRefusals] = useState(0);
	const fields = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (refusals > 0) fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [refusals]);

	const dayError =
		refusals > 0
			? !day
				? tEditor("issues.required")
				: day.toString() < today
					? t("past")
					: null
			: null;
	const fault = refusals > 0 && !closed ? dayFault(ranges) : null;
	const setRange = (key: string, patch: Partial<EditedRange>) =>
		setRanges((current) =>
			current.map((range) => (range.key === key ? { ...range, ...patch } : range)),
		);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setProblem(null);
		const values = {
			id: exception?.id ?? null,
			siteId,
			day: day?.toString() ?? "",
			ranges: closed ? [] : ranges.map(rangeOf),
			note: note || null,
		};
		const parsed = hoursExceptionSchema.safeParse(values);
		const ofNote = parsed.error?.issues.find((issue) => issue.path[0] === "note");
		setNoteIssue(ofNote ? tEditor(issueKey(ofNote.message) as never) : null);
		if (!parsed.success || !day || day.toString() < today || (!closed && dayFault(ranges))) {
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
						selectedKey={String(siteId)}
						onSelectionChange={(key) => setSiteId(Number(key))}
					>
						{data.places.map((item) => (
							<ListBoxItem key={item.siteId} id={String(item.siteId)} textValue={placeName(item)}>
								{placeName(item)}
							</ListBoxItem>
						))}
					</Select>
				) : null}
				<DatePicker
					label={t("day")}
					value={day}
					onChange={setDay}
					isRequired
					minValue={parseIsoDate(today) ?? undefined}
					isInvalid={dayError !== null}
					errorMessage={dayError ?? undefined}
				/>
				<Checkbox isSelected={closed} onChange={setClosed}>
					{t("closed")}
				</Checkbox>
				{closed ? null : (
					<fieldset className="flex flex-col gap-3">
						<legend className="mb-2 text-body font-semibold text-ink">{tHours("hours")}</legend>
						<ul className="flex flex-col gap-3">
							{ranges.map((range, index) => {
								const { start, end } = rangeOf(range);
								const named = start && end ? rangeText({ start, end }, locale) : null;
								const number = ranges.length > 1 ? ` ${index + 1}` : "";
								const field = (edge: "opens" | "closes") => {
									const faulty = fault?.key === range.key && fault.edge === edge;
									return (
										<TimeField
											label={`${tHours("hours")}${number}, ${tHours(edge)}`}
											isLabelHidden
											value={range[edge]}
											onChange={(value) => setRange(range.key, { [edge]: value })}
											hourCycle={24}
											isInvalid={faulty}
											errorMessage={faulty ? tHours(fault.reason) : undefined}
											className={faulty ? "w-56" : "w-30"}
										/>
									);
								};
								return (
									<li key={range.key} className="flex flex-wrap items-start gap-x-2 gap-y-1">
										{field("opens")}
										<span aria-hidden="true" className="py-2 text-ink-muted">
											–
										</span>
										{field("closes")}
										<KindSelect
											label={`${tHours("hours")}${number}, ${tHours("kind")}`}
											kind={range.kind}
											onChange={(kind) => setRange(range.key, { kind })}
										/>
										{ranges.length > 1 ? (
											<Button
												intent="quiet"
												aria-label={[tEditor("sites.remove"), named].filter(Boolean).join(", ")}
												onPress={() =>
													setRanges((current) => current.filter((item) => item.key !== range.key))
												}
											>
												{tEditor("sites.remove")}
											</Button>
										) : null}
									</li>
								);
							})}
						</ul>
						{ranges.length < SCHEDULE_LIMITS.rangesPerDay ? (
							<div className="-ms-3">
								<Button
									intent="quiet"
									onPress={() => setRanges((current) => [...current, suggestedRange(current)])}
								>
									{tHours("add")}
								</Button>
							</div>
						) : null}
					</fieldset>
				)}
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
				{data.hasAgenda && closed ? (
					<p className="text-meta text-ink-muted">{tAgenda("exceptionClosed")}</p>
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
