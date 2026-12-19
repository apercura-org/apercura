"use client";

import {
	ISO_WEEKDAYS,
	type OpeningRange,
	RANGE_KINDS,
	type RangeKind,
	SCHEDULE_LIMITS,
} from "@apercura/core/schedule";
import type { IsoWeekday } from "@apercura/core/time";
import {
	Badge,
	Button,
	Checkbox,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Form,
	ListBoxItem,
	Select,
	TextField,
	TimeField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { openingHoursSchema } from "~/lib/schedule-schema";
import { rangeText, weekdayLabel } from "~/lib/schedule-text";
import { useTRPC } from "~/trpc/client";
import { issueKey } from "../editor/editor-section";
import { type SaveResult, SaveStatus } from "../save-status";
import { CopyHoursDialog } from "./copy-hours-dialog";
import {
	dayFault,
	type EditedRange,
	editedWeek,
	newKey,
	rangeOf,
	suggestedRange,
	weekOf,
} from "./edited-week";
import { addressOf, type SchedulePlace, usePlaceName } from "./schedule-shared";

/** The usual week of one place, saved on its own: day by day, several ranges a day. */
export function HoursEditor({
	organizationId,
	place,
	published,
}: {
	organizationId: string;
	place: SchedulePlace;
	published: boolean;
}) {
	const t = useTranslations("ScheduleEditor.hours");
	const tEditor = useTranslations("Editor");
	const tSchedule = useTranslations("Schedule");
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const save = useMutation(trpc.schedule.saveHours.mutationOptions());
	const [week, setWeek] = useState(() => editedWeek(place.week));
	const [byAppointmentOnly, setByAppointmentOnly] = useState(place.byAppointmentOnly);
	const [closesOnHolidays, setClosesOnHolidays] = useState(place.closesOnHolidays);
	const [note, setNote] = useState(place.note ?? "");
	const [noteIssue, setNoteIssue] = useState<string | null>(null);
	const [copying, setCopying] = useState<IsoWeekday | null>(null);
	const [result, setResult] = useState<SaveResult>(null);
	// Counts the refused saves: from the first one on, the fields to correct say why.
	const [refusals, setRefusals] = useState(0);
	const form = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [refusals]);

	const setDay = (weekday: IsoWeekday, ranges: EditedRange[]) => {
		setResult(null);
		setWeek((current) => ({ ...current, [weekday]: ranges }));
	};
	const setRange = (weekday: IsoWeekday, key: string, patch: Partial<EditedRange>) =>
		setDay(
			weekday,
			week[weekday].map((range) => (range.key === key ? { ...range, ...patch } : range)),
		);

	const onSave = (event: FormEvent) => {
		event.preventDefault();
		const hours = {
			siteId: place.siteId,
			week: weekOf(week) as Record<string, OpeningRange[]>,
			byAppointmentOnly,
			closesOnHolidays,
			note: note || null,
		};
		const parsed = openingHoursSchema.safeParse(hours);
		if (!parsed.success) {
			const ofNote = parsed.error.issues.find((issue) => issue.path[0] === "note");
			setNoteIssue(ofNote ? tEditor(issueKey(ofNote.message) as never) : null);
			setResult({ tone: "error", text: tEditor("failure.invalid") });
			setRefusals((count) => count + 1);
			return;
		}
		setNoteIssue(null);
		setRefusals(0);
		save.mutate(
			{ organizationId, ...hours },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: tEditor(published ? "saved" : "savedDraft") });
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tEditor("failure.generic") }),
			},
		);
	};

	const headingId = `hours-${place.siteId}`;
	const address = addressOf(place);
	return (
		<section aria-labelledby={headingId} ref={form} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h3 id={headingId} className="type-subtitle text-ink">
					{placeName(place)}
				</h3>
				{place.name && address ? <p className="text-meta text-ink-muted">{address}</p> : null}
				{place.hidden ? (
					<p>
						<Badge>{t("hidden")}</Badge>
					</p>
				) : null}
			</div>
			<Form
				onSubmit={onSave}
				validationBehavior="aria"
				aria-labelledby={headingId}
				className="flex flex-col gap-5"
			>
				<DataTable stacked>
					<DataTableHeader>
						<DataTableHeaderCell>{t("day")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("hours")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{ISO_WEEKDAYS.map((weekday) => {
							const ranges = week[weekday];
							const day = weekdayLabel(weekday, locale);
							const fault = refusals > 0 ? dayFault(ranges) : null;
							const field = (range: EditedRange, index: number, edge: "opens" | "closes") => {
								const faulty = fault?.key === range.key && fault.edge === edge;
								return (
									<TimeField
										label={`${day}${ranges.length > 1 ? ` ${index + 1}` : ""}, ${t(edge)}`}
										isLabelHidden
										value={range[edge]}
										onChange={(value) => setRange(weekday, range.key, { [edge]: value })}
										hourCycle={24}
										isInvalid={faulty}
										errorMessage={faulty ? t(fault.reason) : undefined}
										className={faulty ? "w-56" : "w-30"}
									/>
								);
							};
							return (
								<DataTableRow key={weekday}>
									<DataTableCell rowHeader className="font-semibold whitespace-nowrap">
										{day}
									</DataTableCell>
									<DataTableCell>
										{ranges.length === 0 ? (
											<span className="text-meta text-ink-muted">{tSchedule("closed")}</span>
										) : (
											<ul className="flex flex-col gap-3">
												{ranges.map((range, index) => {
													const { start, end } = rangeOf(range);
													const named = start && end ? rangeText({ start, end }, locale) : null;
													return (
														<li
															key={range.key}
															className="flex flex-wrap items-start gap-x-1 gap-y-1 sm:gap-x-2"
														>
															{field(range, index, "opens")}
															<span aria-hidden="true" className="py-2 text-ink-muted">
																–
															</span>
															{field(range, index, "closes")}
															<KindSelect
																label={`${day}${ranges.length > 1 ? ` ${index + 1}` : ""}, ${t("kind")}`}
																kind={range.kind}
																onChange={(kind) => setRange(weekday, range.key, { kind })}
															/>
															<Button
																intent="quiet"
																aria-label={[tEditor("sites.remove"), day, named]
																	.filter(Boolean)
																	.join(", ")}
																onPress={() =>
																	setDay(
																		weekday,
																		ranges.filter((item) => item.key !== range.key),
																	)
																}
															>
																{tEditor("sites.remove")}
															</Button>
														</li>
													);
												})}
											</ul>
										)}
										<span className="-ms-3 mt-1 flex flex-wrap gap-x-1">
											{ranges.length < SCHEDULE_LIMITS.rangesPerDay ? (
												<Button
													intent="quiet"
													aria-label={`${t("add")}, ${day}`}
													onPress={() => setDay(weekday, [...ranges, suggestedRange(ranges)])}
												>
													{t("add")}
												</Button>
											) : null}
											{ranges.length > 0 ? (
												<Button
													intent="quiet"
													aria-label={`${t("copy")}, ${day}`}
													aria-haspopup="dialog"
													onPress={() => setCopying(weekday)}
												>
													{t("copy")}
												</Button>
											) : null}
										</span>
									</DataTableCell>
								</DataTableRow>
							);
						})}
					</DataTableBody>
				</DataTable>
				<Checkbox
					isSelected={byAppointmentOnly}
					onChange={(selected) => {
						setResult(null);
						setByAppointmentOnly(selected);
					}}
				>
					{tSchedule("byAppointment")}
				</Checkbox>
				{place.knowsHolidays ? (
					<Checkbox
						isSelected={closesOnHolidays}
						onChange={(selected) => {
							setResult(null);
							setClosesOnHolidays(selected);
						}}
						description={t("closesOnHolidaysHint")}
					>
						{t("closesOnHolidays")}
					</Checkbox>
				) : null}
				<TextField
					label={t("note")}
					description={t("noteHint", { max: SCHEDULE_LIMITS.note })}
					value={note}
					onChange={(value) => {
						setResult(null);
						setNoteIssue(null);
						setNote(value);
					}}
					maxLength={SCHEDULE_LIMITS.note}
					isInvalid={noteIssue !== null}
					errorMessage={noteIssue ?? undefined}
					className="max-w-[60ch]"
				/>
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
				<SaveStatus result={result} />
			</Form>
			<CopyHoursDialog
				source={copying}
				onClose={() => setCopying(null)}
				onCopy={(targets) => {
					if (copying === null) return;
					setResult(null);
					const ranges = week[copying];
					setWeek((current) => ({
						...current,
						...Object.fromEntries(
							targets.map((target) => [
								target,
								ranges.map((range) => ({ ...range, key: newKey() })),
							]),
						),
					}));
				}}
			/>
		</section>
	);
}

/** What a range is for: by appointment at the place unless the owner says otherwise. */
export function KindSelect({
	label,
	kind,
	onChange,
}: {
	label: string;
	kind: RangeKind;
	onChange: (kind: RangeKind) => void;
}) {
	const tSchedule = useTranslations("Schedule");
	return (
		<Select
			label={label}
			selectedKey={kind}
			onSelectionChange={(key) => {
				const next = RANGE_KINDS.find((item) => item === key);
				if (next) onChange(next);
			}}
			className="w-full sm:w-64"
		>
			{RANGE_KINDS.map((item) => (
				<ListBoxItem key={item} id={item} textValue={tSchedule(`kind.${item}`)}>
					{tSchedule(`kind.${item}`)}
				</ListBoxItem>
			))}
		</Select>
	);
}
