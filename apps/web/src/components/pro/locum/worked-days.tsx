"use client";

import { DAY_PARTS, type DayPart, type LocumDay } from "@apercura/core/locum";
import { Button, Form, ListBoxItem, Select } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import type { LocumLabels } from "~/lib/locum-labels";
import { DayList } from "./day-list";
import { useLocumText } from "./locum-shared";
import { type EngagementStatements, useStatementAction, useStatementApi } from "./statement-shared";

type WorkedDaysData = NonNullable<EngagementStatements["workedDays"]>;

/**
 * The days worked before a replacement was cancelled: one side lists them, the other confirms or
 * sends its own list. Nothing is settled for them before both agree.
 */
export function WorkedDays({
	engagementId,
	organizationId,
	data,
	otherName,
	labels,
	canEngage,
}: {
	engagementId: string;
	/** Set on the practice's side. */
	organizationId: string | null;
	data: WorkedDaysData;
	otherName: string;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.corrections.workedDays");
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const [editing, setEditing] = useState(false);
	const { proposed, agreed, open } = data;
	const toAnswer = proposed !== null && !proposed.mine;
	const writing = open && canEngage && (editing || (!proposed && !agreed));
	const start = proposed?.days ?? agreed;

	return (
		<section aria-labelledby="worked-days" className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<h3 id="worked-days" className="type-subtitle text-ink">
					{t("heading")}
				</h3>
				<p className="max-w-[65ch] text-body text-ink">{t("intro")}</p>
			</div>
			{agreed ? (
				<div className="flex flex-col gap-2">
					<p className="text-body text-ink">{t("agreed")}</p>
					<DayList days={agreed} />
				</div>
			) : null}
			{proposed ? (
				<div className="flex flex-col gap-2">
					<p className="text-body font-semibold text-ink">
						{proposed.mine ? t("mine", { name: otherName }) : t("theirs", { name: otherName })}
					</p>
					<DayList days={proposed.days} />
				</div>
			) : null}
			{open && !canEngage && (toAnswer || !agreed) ? (
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("assistantNote")}</p>
			) : null}
			{!open ? <p className="max-w-[65ch] text-meta text-ink-muted">{t("closed")}</p> : null}
			{writing ? (
				<WorkedDaysForm
					// A list that came meanwhile is another starting point.
					key={proposed?.id ?? "none"}
					workable={data.workable}
					start={start}
					labels={labels}
					isPending={action.isPending}
					onClose={proposed || agreed ? () => setEditing(false) : undefined}
					onSend={async (days) => {
						const sent = await action.run(() => api.proposeWorkedDays({ engagementId, days }), {
							done: t("sent"),
						});
						if (sent) setEditing(false);
					}}
				/>
			) : open && canEngage ? (
				<div className="flex flex-wrap gap-3">
					{toAnswer ? (
						<Button
							intent="stamp"
							isPending={action.isPending}
							onPress={() =>
								void action.run(
									() => api.confirmWorkedDays({ engagementId, listId: proposed.id }),
									{ done: t("confirmed") },
								)
							}
						>
							{t("confirm")}
						</Button>
					) : null}
					<Button intent="ink" isPending={action.isPending} onPress={() => setEditing(true)}>
						{t(toAnswer ? "propose" : "change")}
					</Button>
				</div>
			) : null}
			{action.status}
		</section>
	);
}

/** A day that was not worked: no part of it is in the list sent. */
const NOT_WORKED = "none";

/** One answer for each planned day until the cancellation: what was worked of it, or nothing. */
function WorkedDaysForm({
	workable,
	start,
	labels,
	isPending,
	onSend,
	onClose,
}: {
	workable: WorkedDaysData["workable"];
	/** The list to start from: the one that waits, else the agreed one, else what was planned. */
	start: readonly LocumDay[] | null;
	labels: LocumLabels;
	isPending: boolean;
	onSend: (days: LocumDay[]) => Promise<void>;
	/** Absent while no list exists: there is nothing to go back to. */
	onClose?: () => void;
}) {
	const t = useTranslations("Locum.corrections.workedDays");
	const tCommon = useTranslations("Agenda.common");
	const text = useLocumText(labels);
	const [answers, setAnswers] = useState<Record<string, DayPart | typeof NOT_WORKED>>(() => {
		const listed = new Map(start?.map((day) => [day.date, day.part]));
		return Object.fromEntries(
			workable.map(({ date, part, accepted }) => [
				date,
				accepted ?? (start ? (listed.get(date) ?? NOT_WORKED) : part),
			]),
		);
	});
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		void onSend(
			workable.flatMap(({ date }) => {
				const part = answers[date];
				return part && part !== NOT_WORKED ? [{ date, part }] : [];
			}),
		);
	};
	return (
		<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
			<fieldset className="flex flex-col gap-4">
				<legend className="type-subtitle text-ink">{t("question")}</legend>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("hint")}</p>
				<ul className="grid max-w-3xl gap-4 sm:grid-cols-2">
					{workable.map((day) => (
						<li key={day.date}>
							<Select
								label={text.day(day.date)}
								description={day.accepted ? t("settled") : undefined}
								isDisabled={day.accepted !== null}
								selectedKey={answers[day.date] ?? NOT_WORKED}
								onSelectionChange={(key) =>
									key !== null &&
									setAnswers((all) => ({
										...all,
										[day.date]: key as DayPart | typeof NOT_WORKED,
									}))
								}
							>
								{[
									// A day planned for one half cannot have been worked for the other.
									...(day.part === "full" ? DAY_PARTS : [day.part]).map((part) => (
										<ListBoxItem key={part} id={part}>
											{text.part(part)}
										</ListBoxItem>
									)),
									<ListBoxItem key={NOT_WORKED} id={NOT_WORKED}>
										{t("notWorked")}
									</ListBoxItem>,
								]}
							</Select>
						</li>
					))}
				</ul>
			</fieldset>
			<div className="flex flex-wrap gap-3">
				<Button intent="stamp" type="submit" isPending={isPending}>
					{t("send")}
				</Button>
				{onClose ? (
					<Button intent="ink" onPress={onClose}>
						{tCommon("close")}
					</Button>
				) : null}
			</div>
		</Form>
	);
}
