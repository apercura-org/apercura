"use client";

import { type LocumParty, otherParty } from "@apercura/core/locum";
import {
	Button,
	buttonClass,
	DatePicker,
	Form,
	Notice,
	Radio,
	RadioGroup,
	SkeletonText,
	TextField,
} from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link } from "~/i18n/navigation";
import { parseIsoDate } from "~/lib/agenda-time";
import type { LocumLabels } from "~/lib/locum-labels";
import {
	type BilledParty,
	feeNoteNumber,
	feeNoteSchema,
	STATEMENT_FIELDS,
	VAT_GROUNDS,
} from "~/lib/locum-statement-schema";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { AddressFields, BillingForm } from "./billing-form";
import { CreditNoteStep, OtherDocuments, ReplacedNote } from "./credit-note";
import { useLocumText } from "./locum-shared";
import {
	type BillingDetails,
	documentHref,
	type StatementDetail,
	useStatementAction,
	useStatementApi,
	useStatementKey,
} from "./statement-shared";
import { useFocusInvalid } from "./use-focus-invalid";

/** The fee note of an accepted statement: issued by the side that is owed, read by both. */
export function FeeNoteSection({
	statement,
	names,
	organizationId,
	labels,
	canEngage,
}: {
	statement: StatementDetail;
	names: Record<LocumParty, string>;
	organizationId: string | null;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.statements.feeNote");
	const tCredit = useTranslations("Locum.corrections.creditNote");
	const text = useLocumText(labels);
	const [writing, setWriting] = useState(false);
	const { feeNote, status, settlement } = statement;
	const { issued, mine, toCredit, covering, others } = feeNote;
	const due = status === "accepted" && settlement?.due;
	if (!issued && !due && !toCredit && (others.length === 0 || status === "draft")) return null;
	return (
		<section aria-labelledby="fee-note" className="flex flex-col gap-4">
			<h2 id="fee-note" className="type-title text-ink">
				{t("heading")}
			</h2>
			{issued ? (
				<>
					<p className="text-body text-ink">
						{t("issued", {
							number: feeNoteNumber(issued.number),
							date: text.shortDay(issued.issuedOn),
						})}
					</p>
					{status !== "superseded" ? null : feeNote.credits || feeNote.credit ? (
						<ReplacedNote statement={statement} organizationId={organizationId} labels={labels} />
					) : (
						<Notice role="none">{t("superseded")}</Notice>
					)}
					<div>
						<a
							href={documentHref(`fee-notes/${statement.id}`, organizationId)}
							className={buttonClass("ink")}
							download
						>
							{t("download")}
						</a>
					</div>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("keep")}</p>
				</>
			) : toCredit ? (
				<CreditNoteStep
					toCredit={toCredit}
					organizationId={organizationId}
					labels={labels}
					canEngage={canEngage}
				/>
			) : covering ? (
				<p className="max-w-[65ch] text-body text-ink">
					{tCredit("covering", {
						number: feeNoteNumber(covering.number),
						date: text.shortDay(covering.issuedOn),
					})}
				</p>
			) : !due ? null : !mine ? (
				<p className="max-w-[65ch] text-body text-ink">
					{t("theirs", { name: names[otherParty(statement.side)] })}
				</p>
			) : !canEngage ? (
				<p className="max-w-[65ch] text-body text-ink">{t("assistantNote")}</p>
			) : writing ? (
				<FeeNoteWriter statement={statement} organizationId={organizationId} />
			) : (
				<>
					<p className="max-w-[65ch] text-body text-ink">{t("intro")}</p>
					<div>
						<Button intent="stamp" onPress={() => setWriting(true)}>
							{t("start")}
						</Button>
					</div>
				</>
			)}
			<OtherDocuments documents={others} organizationId={organizationId} labels={labels} />
		</section>
	);
}

/** The issuer's details first, if they were never typed, then the note itself. */
function FeeNoteWriter({
	statement,
	organizationId,
}: {
	statement: StatementDetail;
	organizationId: string | null;
}) {
	const t = useTranslations("Locum.statements.feeNote");
	const tCommon = useTranslations("Agenda.common");
	const tLocum = useTranslations("Locum.common");
	const api = useStatementApi(organizationId);
	const key = useStatementKey();
	const query = useQuery({
		queryKey: key("fee-note", organizationId, statement.id),
		queryFn: () => api.feeNoteForm({ statementId: statement.id }),
	});
	if (query.isError) {
		return (
			<Notice tone="error">
				{tLocum("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	if (!query.data) return <SkeletonText lines={4} label={t("heading")} />;
	const { issuer, client } = query.data;
	return issuer ? (
		<FeeNoteForm
			statement={statement}
			organizationId={organizationId}
			issuer={issuer}
			initial={client}
		/>
	) : (
		<div className="flex flex-col gap-4">
			<h3 className="type-subtitle text-ink">{t("issuer")}</h3>
			<p className="max-w-[65ch] text-body text-ink">{t("issuerFirst")}</p>
			<BillingForm initial={null} organizationId={organizationId} />
		</div>
	);
}

function FeeNoteForm({
	statement,
	organizationId,
	issuer,
	initial,
}: {
	statement: StatementDetail;
	organizationId: string | null;
	issuer: BillingDetails;
	initial: BilledParty;
}) {
	const t = useTranslations("Locum.statements.feeNote");
	const tBilling = useTranslations("Locum.statements.billing");
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const { form, focusInvalid } = useFocusInvalid();
	const ground = VAT_GROUNDS[statement.side];
	// Nothing is chosen beforehand: whether VAT is due is the issuer's to say.
	const [vat, setVat] = useState<string | null>(null);
	const [client, setClient] = useState(initial);
	const [dueOn, setDueOn] = useState<CalendarDate | null>(null);
	const [submitted, setSubmitted] = useState(false);
	const parsed = feeNoteSchema.safeParse({ vat, client, dueOn: dueOn?.toString() ?? null });
	const issues = new Set(
		parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.at(-1)),
	);
	const wrong = (field: PropertyKey) => submitted && issues.has(field);
	const set = (field: keyof BilledParty) => (value: string) =>
		setClient((all) => ({ ...all, [field]: value }));
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		void action.run(() => api.issueFeeNote({ statementId: statement.id, data: parsed.data }));
	};
	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-8">
				<div className="flex flex-col gap-2">
					<h3 className="type-subtitle text-ink">{t("issuer")}</h3>
					<p className="text-body text-ink">
						{issuer.soleTrader ? t("soleTrader", { name: issuer.name }) : issuer.name}
						<br />
						{issuer.addressLine}
						<br />
						{issuer.postcode} {issuer.town}
						<br />
						<span className="tabular">{t("siren", { siren: issuer.siren })}</span>
					</p>
					<p>
						<Link
							href={{
								pathname: PRO_ROUTES.locumBilling,
								query: { cote: organizationId === null ? "remplacant" : "cabinet" },
							}}
							className="link inline-flex min-h-11 items-center"
						>
							{t("editIssuer")}
						</Link>
					</p>
				</div>
				<fieldset className="flex flex-col gap-4">
					<legend className="type-subtitle text-ink">{t("client")}</legend>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("clientHint")}</p>
					<TextField
						label={tBilling("name")}
						value={client.name}
						onChange={set("name")}
						maxLength={STATEMENT_FIELDS.name}
						isRequired
						isInvalid={wrong("name")}
						errorMessage={tBilling("required")}
					/>
					<AddressFields
						values={client}
						onChange={{
							addressLine: set("addressLine"),
							postcode: set("postcode"),
							town: set("town"),
						}}
						wrong={wrong}
					/>
				</fieldset>
				<div className="flex flex-col gap-3">
					<RadioGroup
						label={t("vat.label")}
						description={t(`vat.${ground}Hint`)}
						value={vat}
						onChange={setVat}
						isInvalid={wrong("vat") && vat !== "other"}
						errorMessage={t("vat.required")}
					>
						<Radio value={ground}>{t(`vat.${ground}`)}</Radio>
						<Radio value="other">{t("vat.other")}</Radio>
					</RadioGroup>
					{vat === "other" ? <Notice>{t("vat.otherHint")}</Notice> : null}
				</div>
				<DatePicker
					label={t("dueOn")}
					description={t("dueOnHint")}
					value={dueOn}
					onChange={setDueOn}
					minValue={parseIsoDate(statement.today) ?? undefined}
				/>
				{vat === "other" ? null : (
					<div className="flex flex-col gap-3">
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("final")}</p>
						<div>
							<Button intent="stamp" type="submit" isPending={action.isPending}>
								{t("issue")}
							</Button>
						</div>
					</div>
				)}
				{action.status}
			</Form>
		</div>
	);
}
