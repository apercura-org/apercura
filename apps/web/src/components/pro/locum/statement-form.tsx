"use client";

import { type LocumParty, type StatementDay, settleStatement } from "@apercura/core/locum";
import {
	Button,
	Checkbox,
	Dialog,
	DialogTrigger,
	FieldError,
	Form,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import type { LocumLabels } from "~/lib/locum-labels";
import { STATEMENT_FIELDS, statementDataSchema } from "~/lib/locum-statement-schema";
import { useLocumText } from "./locum-shared";
import { StatementBreakdown } from "./statement-breakdown";
import {
	hundredths,
	isShare,
	NoPatientData,
	type StatementDetail,
	useAmounts,
	useDecimalText,
	useStatementAction,
	useStatementApi,
} from "./statement-shared";
import { useFocusInvalid } from "./use-focus-invalid";

interface Typed {
	fees: string;
	travel: string;
}

const MAX_DAY = STATEMENT_FIELDS.dayAmount * 100;
const isAmount = (cents: number | null) =>
	cents === null || (!Number.isNaN(cents) && cents <= MAX_DAY);

/**
 * Writing a draft: one total a day, the terms, one short note. The result is worked out as the
 * amounts are typed, by the same function as the server's, which checks everything again.
 */
export function StatementForm({
	statement,
	names,
	organizationId,
	labels,
	canEngage,
	onDiscarded,
}: {
	statement: StatementDetail;
	names: Record<LocumParty, string>;
	organizationId: string | null;
	labels: LocumLabels;
	canEngage: boolean;
	onDiscarded: () => void;
}) {
	const t = useTranslations("Locum.statements.form");
	const tCommon = useTranslations("Agenda.common");
	const text = useLocumText(labels);
	const format = useFormatter();
	// Without the year, which the title of the page gives.
	const dayName = (date: string) =>
		format.dateTime(new Date(`${date}T12:00:00Z`), {
			timeZone: "UTC",
			weekday: "long",
			day: "numeric",
			month: "long",
		});
	const { money } = useAmounts();
	const decimal = useDecimalText();
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const { form, focusInvalid } = useFocusInvalid();
	const daysErrorId = useId();
	// The revision this form was read at: a change made elsewhere is refused, never overwritten.
	const [revision, setRevision] = useState(statement.revision);
	const [typed, setTyped] = useState<Record<string, Typed>>(() =>
		Object.fromEntries(
			statement.days.map(({ date, amounts }) => [
				date,
				{
					fees: decimal(amounts?.feesCents ?? null),
					travel: amounts && amounts.travelCents > 0 ? decimal(amounts.travelCents) : "",
				},
			]),
		),
	);
	const [travels, setTravels] = useState(statement.worked.some((day) => day.travelCents > 0));
	const [share, setShare] = useState(decimal(statement.terms.locumShareBps));
	const [travelShare, setTravelShare] = useState(decimal(statement.terms.travelShareBps));
	const [minimum, setMinimum] = useState(decimal(statement.terms.dailyMinimumCents));
	const [note, setNote] = useState(statement.note ?? "");
	const [submitted, setSubmitted] = useState(false);

	const typedOn = (date: string): Typed => typed[date] ?? { fees: "", travel: "" };
	const type = (date: string, change: Partial<Typed>) =>
		setTyped((all) => ({ ...all, [date]: { ...typedOn(date), ...change } }));

	const days = statement.days.map((day) => {
		const fees = hundredths(typedOn(day.date).fees);
		const travel = travels ? hundredths(typedOn(day.date).travel) : null;
		return {
			...day,
			toCome: day.date > statement.today,
			fees,
			travel,
			feesWrong: !isAmount(fees),
			// Travel allowances belong to a worked day: its fees are typed too, even 0.
			travelWrong: !isAmount(travel) || (travel !== null && fees === null),
		};
	});
	const worked: StatementDay[] = days.flatMap(({ date, part, fees, travel }) =>
		fees === null ? [] : [{ date, part, feesCents: fees, travelCents: travel ?? 0 }],
	);
	const hasTravel = worked.some((day) => day.travelCents > 0);
	const locumShareBps = hundredths(share);
	const travelShareBps = travels ? hundredths(travelShare) : null;
	const dailyMinimumCents = hundredths(minimum);
	const parsed = statementDataSchema.safeParse({
		days: worked.map(({ date, feesCents, travelCents }) => ({ date, feesCents, travelCents })),
		locumShareBps,
		travelShareBps,
		// 0 is no guarantee.
		dailyMinimumCents: dailyMinimumCents === 0 ? null : dailyMinimumCents,
		note,
	});
	const issues = new Set(parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]));
	const noTerms = locumShareBps === null && !dailyMinimumCents;
	const noTravelShare = hasTravel && travelShareBps === null;
	const valid =
		parsed.success &&
		days.every((day) => !day.feesWrong && !day.travelWrong) &&
		!noTerms &&
		!noTravelShare;
	const data = valid ? parsed.data : null;
	const settlement = data
		? settleStatement(worked, { collectedBy: statement.terms.collectedBy, ...data })
		: null;
	const needsDays = worked.length === 0 && !statement.corrects;

	const save = async () => {
		setSubmitted(true);
		if (!data) {
			focusInvalid();
			return null;
		}
		const saved = await action.run(() => api.save({ statementId: statement.id, revision, data }), {
			done: t("saved"),
		});
		if (saved) setRevision(saved.revision);
		return saved;
	};
	const send = async () => {
		const saved = await save();
		if (saved) {
			await action.run(() => api.send({ statementId: statement.id, revision: saved.revision }));
		}
	};
	const [asked, setAsked] = useState(false);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setAsked(true);
		if (needsDays) {
			focusInvalid();
			return;
		}
		void send();
	};
	const daysError = asked && needsDays ? t("daysRequired") : null;

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-12">
				<section aria-labelledby="statement-amounts" className="flex flex-col gap-4">
					<div className="flex flex-col gap-2">
						<h2 id="statement-amounts" className="type-title text-ink">
							{t("amounts")}
						</h2>
						<p className="max-w-[65ch] text-body text-ink">{t("amountsHint")}</p>
					</div>
					<NoPatientData />
					<Checkbox isSelected={travels} onChange={setTravels}>
						{t("withTravel")}
					</Checkbox>
					{/* Reached by the focus when no day is filled in: the error names what to do. */}
					<fieldset
						aria-describedby={daysError ? daysErrorId : undefined}
						data-invalid={daysError ? "" : undefined}
						tabIndex={-1}
						className="flex flex-col gap-4 outline-none"
					>
						<legend className="sr-only">{t("amounts")}</legend>
						<FieldError id={daysErrorId}>{daysError}</FieldError>
						<ul
							className={
								travels
									? "flex max-w-3xl flex-col gap-4"
									: "grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3"
							}
						>
							{days.map((day) => {
								const name =
									day.part === "full"
										? dayName(day.date)
										: t("partOfDay", { day: dayName(day.date), part: text.part(day.part) });
								return (
									<li
										key={day.date}
										className={travels ? "grid gap-x-8 gap-y-2 sm:grid-cols-2" : undefined}
									>
										<TextField
											label={t(travels ? "feesOn" : "on", { day: name })}
											description={day.toCome ? t("toCome") : undefined}
											value={typedOn(day.date).fees}
											onChange={(fees) => type(day.date, { fees })}
											inputMode="decimal"
											autoComplete="off"
											maxLength={12}
											isDisabled={day.toCome}
											isInvalid={submitted && day.feesWrong}
											errorMessage={t("amountInvalid", { max: money(MAX_DAY) })}
											inputClassName="tabular"
										/>
										{travels ? (
											<TextField
												label={t("travelOn", { day: name })}
												value={typedOn(day.date).travel}
												onChange={(travel) => type(day.date, { travel })}
												inputMode="decimal"
												autoComplete="off"
												maxLength={12}
												isDisabled={day.toCome}
												isInvalid={submitted && day.travelWrong}
												errorMessage={
													isAmount(day.travel)
														? t("travelWithoutFees")
														: t("amountInvalid", { max: money(MAX_DAY) })
												}
												inputClassName="tabular"
											/>
										) : null}
									</li>
								);
							})}
						</ul>
					</fieldset>
				</section>

				<section aria-labelledby="statement-terms" className="flex flex-col gap-4">
					<div className="flex flex-col gap-2">
						<h2 id="statement-terms" className="type-title text-ink">
							{t("terms")}
						</h2>
						<p className="max-w-[65ch] text-body text-ink">
							{t(statement.agreed.fromContract ? "termsHintContract" : "termsHint")}
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						<TextField
							label={t("share")}
							value={share}
							onChange={setShare}
							inputMode="decimal"
							maxLength={6}
							isInvalid={submitted && (!isShare(locumShareBps) || noTerms)}
							errorMessage={noTerms ? t("termsRequired") : t("shareInvalid")}
						/>
						<TextField
							label={t("minimum")}
							description={t("minimumHint")}
							value={minimum}
							onChange={setMinimum}
							inputMode="decimal"
							maxLength={12}
							isInvalid={submitted && issues.has("dailyMinimumCents")}
							errorMessage={t("minimumInvalid")}
						/>
						{travels ? (
							<TextField
								label={t("travelShare")}
								value={travelShare}
								onChange={setTravelShare}
								inputMode="decimal"
								maxLength={6}
								isInvalid={submitted && (!isShare(travelShareBps) || noTravelShare)}
								errorMessage={t("shareInvalid")}
							/>
						) : null}
					</div>
				</section>

				<StatementBreakdown
					settlement={settlement}
					terms={{
						collectedBy: statement.terms.collectedBy,
						locumShareBps,
						travelShareBps,
						dailyMinimumCents: dailyMinimumCents || null,
					}}
					agreed={statement.agreed}
					names={names}
				/>

				<TextAreaField
					className="max-w-3xl"
					label={t("note")}
					description={t("noteHint")}
					value={note}
					onChange={setNote}
					maxLength={STATEMENT_FIELDS.note}
					rows={3}
					isInvalid={submitted && issues.has("note")}
					errorMessage={t("noteInvalid")}
				/>

				<div className="flex flex-col gap-4">
					{statement.periodOver ? null : (
						<p className="max-w-[65ch] text-body text-ink">
							{t("notOver", { date: text.day(statement.endsOn) })}
						</p>
					)}
					{canEngage ? null : (
						<p className="max-w-[65ch] text-body text-ink">{t("assistantNote")}</p>
					)}
					<div className="flex flex-wrap gap-3">
						{canEngage && statement.periodOver ? (
							<Button intent="stamp" type="submit" isPending={action.isPending}>
								{t("send")}
							</Button>
						) : null}
						<Button intent="ink" isPending={action.isPending} onPress={() => void save()}>
							{t("save")}
						</Button>
						<DialogTrigger>
							<Button intent="quiet">{t("discard")}</Button>
							<Dialog
								role="alertdialog"
								title={t("discardDialog.title")}
								closeLabel={tCommon("close")}
							>
								{({ close }) => (
									<div className="flex flex-col gap-4">
										<p className="text-body text-ink">{t("discardDialog.body")}</p>
										<div className="flex flex-wrap gap-3">
											<Button
												intent="ink"
												onPress={async () => {
													close();
													const gone = await action.run(
														async () => {
															await api.discard({ statementId: statement.id, revision });
															return true;
														},
														{ leaving: true },
													);
													if (gone) onDiscarded();
												}}
											>
												{t("discardDialog.confirm")}
											</Button>
											<Button intent="ink" onPress={close}>
												{tCommon("keep")}
											</Button>
										</div>
									</div>
								)}
							</Dialog>
						</DialogTrigger>
					</div>
					{action.status}
				</div>
			</Form>
		</div>
	);
}
