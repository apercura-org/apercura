"use client";

import { type LocumParty, otherParty } from "@apercura/core/locum";
import {
	Button,
	buttonClass,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Dialog,
	DialogTrigger,
	Form,
	Notice,
	TextField,
} from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { contestReasonSchema, STATEMENT_FIELDS } from "~/lib/locum-statement-schema";
import { FeeNoteSection } from "./fee-note-section";
import { useLocumText } from "./locum-shared";
import { StatementBreakdown } from "./statement-breakdown";
import { StatementForm } from "./statement-form";
import {
	documentHref,
	StatementBadge,
	type StatementDetail,
	useAmounts,
	useStatementAction,
	useStatementApi,
	useStatementKey,
	useStatementRead,
} from "./statement-shared";
import { useFocusInvalid } from "./use-focus-invalid";

/** One statement, for either side: written while a draft, then read, answered and settled. */
export function StatementView({
	initial,
	organizationId,
	labels,
	canEngage,
}: {
	initial: StatementDetail;
	/** Set on the practice's side. */
	organizationId: string | null;
	labels: LocumLabels;
	/** An assistant prepares a statement; the owner and the practitioners send and answer it. */
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.statements.page");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const text = useLocumText(labels);
	const router = useRouter();
	const api = useStatementApi(organizationId);
	const key = useStatementKey();
	const action = useStatementAction();
	const { data: statement } = useQuery({
		queryKey: key("statement", organizationId, initial.id),
		queryFn: () => api.get({ statementId: initial.id }),
		initialData: initial,
	});
	useStatementRead(statement, organizationId);
	const { status, writer, engagement, corrects } = statement;
	const names: Record<LocumParty, string> = {
		locum: engagement.locumName,
		practice: engagement.replacedName,
	};
	const other = names[otherParty(statement.side)];
	const at = { statementId: statement.id, revision: statement.revision };
	const onDay = (instant: Date) =>
		format.dateTime(instant, {
			timeZone: engagement.timeZone,
			day: "numeric",
			month: "long",
			year: "numeric",
		});
	const toEngagement = {
		pathname: "/pro/remplacements/engagements/[id]",
		params: { id: engagement.id },
	} as const;
	const correct = async () => {
		const created = await action.run(() => api.correct({ statementId: statement.id }));
		if (created) {
			router.push({ pathname: "/pro/remplacements/releves/[id]", params: { id: created.id } });
		}
	};
	const open = engagement.status !== "cancelled";

	return (
		<div className="flex flex-col gap-12">
			<section aria-label={t("stateLabel")} className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<StatementBadge status={status} />
					<p className="text-body text-ink">
						{t(`state.${writer ? "writer" : "reader"}.${status}`, { name: other })}
					</p>
				</div>
				{statement.acceptedAt ? (
					<p className="text-meta text-ink-muted">
						{t("acceptedOn", { date: onDay(statement.acceptedAt) })}
					</p>
				) : statement.sentAt ? (
					<p className="text-meta text-ink-muted">
						{t("sentOn", { date: onDay(statement.sentAt) })}
					</p>
				) : null}
				{corrects ? (
					<p className="text-body text-ink">
						<Link
							href={{ pathname: "/pro/remplacements/releves/[id]", params: { id: corrects.id } }}
							className="link"
						>
							{t(status === "accepted" || status === "superseded" ? "corrected" : "corrects", {
								date: corrects.acceptedAt ? onDay(corrects.acceptedAt) : "",
							})}
						</Link>
					</p>
				) : null}
				{statement.correctedBy ? (
					<p className="text-body text-ink">
						<Link
							href={{
								pathname: "/pro/remplacements/releves/[id]",
								params: { id: statement.correctedBy },
							}}
							className="link"
						>
							{t("correctedBy")}
						</Link>
					</p>
				) : null}
				{status === "contested" && statement.contestReason ? (
					<Notice role="none" title={t("contestedBecause")}>
						<span className="break-words">{statement.contestReason}</span>
					</Notice>
				) : null}
				<div className="flex flex-wrap items-center gap-3">
					{!writer && status === "sent" && canEngage ? (
						<>
							<DialogTrigger>
								<Button intent="stamp" isPending={action.isPending}>
									{t("accept")}
								</Button>
								<Dialog
									role="alertdialog"
									title={t("acceptDialog.title")}
									closeLabel={tCommon("close")}
								>
									{({ close }) => (
										<div className="flex flex-col gap-4">
											<p className="text-body text-ink">{t("acceptDialog.body")}</p>
											<div className="flex flex-wrap gap-3">
												<Button
													intent="stamp"
													onPress={() => {
														close();
														void action.run(() => api.accept(at), { done: t("accepted") });
													}}
												>
													{t("acceptDialog.confirm")}
												</Button>
												<Button intent="ink" onPress={close}>
													{t("acceptDialog.cancel")}
												</Button>
											</div>
										</div>
									)}
								</Dialog>
							</DialogTrigger>
							<Contest
								isPending={action.isPending}
								onContest={(reason) =>
									void action.run(() => api.contest({ ...at, reason }), { done: t("contested") })
								}
							/>
						</>
					) : null}
					{writer && (status === "sent" || status === "contested") && canEngage ? (
						<Button
							intent={status === "contested" ? "stamp" : "ink"}
							isPending={action.isPending}
							onPress={() => void action.run(() => api.revise(at), { done: t("revised") })}
						>
							{t(status === "contested" ? "rework" : "takeBack")}
						</Button>
					) : null}
					{writer && status === "accepted" && open && !statement.correctedBy ? (
						<Button intent="ink" isPending={action.isPending} onPress={() => void correct()}>
							{t("correct")}
						</Button>
					) : null}
					{status === "draft" ? null : (
						<a
							href={documentHref(`statements/${statement.id}`, organizationId)}
							className={buttonClass("ink")}
							download
						>
							{t("download")}
						</a>
					)}
				</div>
				{!writer && status === "sent" && !canEngage ? (
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("assistantNote")}</p>
				) : null}
				{action.status}
			</section>

			{status === "draft" ? (
				<StatementForm
					// A statement taken back is written again from what it says now.
					key={statement.id}
					statement={statement}
					names={names}
					organizationId={organizationId}
					labels={labels}
					canEngage={canEngage}
					onDiscarded={() => router.push(toEngagement)}
				/>
			) : (
				<>
					<StatementBreakdown
						settlement={statement.settlement}
						terms={statement.terms}
						agreed={statement.agreed}
						names={names}
					/>
					{statement.note ? (
						<section aria-labelledby="statement-note" className="flex flex-col gap-2">
							<h2 id="statement-note" className="type-title text-ink">
								{t("note")}
							</h2>
							<p className="max-w-[65ch] break-words text-body text-ink">{statement.note}</p>
						</section>
					) : null}
					<StatementDays statement={statement} dayName={text.day} partName={text.part} />
					<FeeNoteSection
						statement={statement}
						names={names}
						organizationId={organizationId}
						labels={labels}
						canEngage={canEngage}
					/>
				</>
			)}
			<p>
				<Link href={toEngagement} className="link inline-flex min-h-11 items-center">
					{t("back")}
				</Link>
			</p>
		</div>
	);
}

/** The days of a sent statement, those not worked included: nothing is left to guess. */
function StatementDays({
	statement,
	dayName,
	partName,
}: {
	statement: StatementDetail;
	dayName: (date: string) => string;
	partName: (part: "full" | "morning" | "afternoon") => string;
}) {
	const t = useTranslations("Locum.statements.days");
	const { money } = useAmounts();
	const travels = statement.worked.some((day) => day.travelCents > 0);
	return (
		<section aria-labelledby="statement-days" className="flex flex-col gap-4">
			<h2 id="statement-days" className="type-title text-ink">
				{t("heading")}
			</h2>
			<DataTable stacked aria-labelledby="statement-days">
				<DataTableHeader>
					<DataTableHeaderCell>{t("day")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("part")}</DataTableHeaderCell>
					<DataTableHeaderCell align="end">{t("fees")}</DataTableHeaderCell>
					{travels ? <DataTableHeaderCell align="end">{t("travel")}</DataTableHeaderCell> : null}
				</DataTableHeader>
				<DataTableBody>
					{statement.days.map((day) => (
						<DataTableRow key={day.date}>
							<DataTableCell rowHeader>{dayName(day.date)}</DataTableCell>
							<DataTableCell label={t("part")}>{partName(day.part)}</DataTableCell>
							<DataTableCell label={t("fees")} align="end" className="max-md:text-start">
								<span className="tabular">
									{day.amounts ? money(day.amounts.feesCents) : t("notWorked")}
								</span>
							</DataTableCell>
							{travels ? (
								<DataTableCell label={t("travel")} align="end" className="max-md:text-start">
									<span className="tabular">
										{day.amounts ? money(day.amounts.travelCents) : t("notWorked")}
									</span>
								</DataTableCell>
							) : null}
						</DataTableRow>
					))}
				</DataTableBody>
			</DataTable>
		</section>
	);
}

/** Refusing a statement: the reason is asked because the side that wrote it reads it. */
function Contest({
	isPending,
	onContest,
}: {
	isPending: boolean;
	onContest: (reason: string) => void;
}) {
	const t = useTranslations("Locum.statements.page");
	const tCommon = useTranslations("Agenda.common");
	const { form, focusInvalid } = useFocusInvalid();
	const [isOpen, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const parsed = contestReasonSchema.safeParse(reason);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		setOpen(false);
		onContest(parsed.data);
	};
	return (
		<>
			<Button intent="ink" isPending={isPending} onPress={() => setOpen(true)}>
				{t("contest")}
			</Button>
			<Dialog
				title={t("contestDialog.title")}
				closeLabel={tCommon("close")}
				isOpen={isOpen}
				onOpenChange={setOpen}
			>
				{({ close }) => (
					<div ref={form}>
						<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
							<p className="text-body text-ink">{t("contestDialog.body")}</p>
							<TextField
								label={t("contestDialog.reason")}
								description={t("contestDialog.reasonHint")}
								value={reason}
								onChange={setReason}
								maxLength={STATEMENT_FIELDS.reason}
								isRequired
								isInvalid={submitted && !parsed.success}
								errorMessage={t("contestDialog.reasonInvalid")}
							/>
							<div className="flex flex-wrap gap-3">
								<Button intent="stamp" type="submit">
									{t("contestDialog.confirm")}
								</Button>
								<Button intent="ink" onPress={close}>
									{t("contestDialog.cancel")}
								</Button>
							</div>
						</Form>
					</div>
				)}
			</Dialog>
		</>
	);
}
