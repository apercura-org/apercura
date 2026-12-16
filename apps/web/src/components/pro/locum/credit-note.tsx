"use client";

import { Button, buttonClass, Dialog, DialogTrigger, Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { useLocumText } from "./locum-shared";
import {
	documentHref,
	type StatementDetail,
	useStatementAction,
	useStatementApi,
} from "./statement-shared";

type FeeNotes = StatementDetail["feeNote"];

/**
 * The issuer's former note, once a correction says something else is due: it is never changed, a
 * credit note cancels it, then a new note may follow.
 */
export function CreditNoteStep({
	toCredit,
	organizationId,
	labels,
	canEngage,
}: {
	toCredit: NonNullable<FeeNotes["toCredit"]>;
	organizationId: string | null;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.corrections.creditNote");
	const text = useLocumText(labels);
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const number = feeNoteNumber(toCredit.number);
	return (
		<div className="flex flex-col gap-4">
			<p className="max-w-[65ch] text-body text-ink">
				{t("needed", { number, date: text.shortDay(toCredit.issuedOn) })}
			</p>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("accountant")}</p>
			{canEngage ? (
				<div>
					<DialogTrigger>
						<Button intent="stamp" isPending={action.isPending}>
							{t("issue", { number })}
						</Button>
						<Dialog role="alertdialog" title={t("dialog.title")} closeLabel={t("dialog.cancel")}>
							{({ close }) => (
								<div className="flex flex-col gap-4">
									<p className="text-body text-ink">{t("dialog.body", { number })}</p>
									<div className="flex flex-wrap gap-3">
										<Button
											intent="stamp"
											onPress={() => {
												close();
												void action.run(() =>
													api.issueCreditNote({ statementId: toCredit.statementId }),
												);
											}}
										>
											{t("dialog.confirm")}
										</Button>
										<Button intent="ink" onPress={close}>
											{t("dialog.cancel")}
										</Button>
									</div>
								</div>
							)}
						</Dialog>
					</DialogTrigger>
				</div>
			) : (
				<p className="max-w-[65ch] text-body text-ink">{t("assistantNote")}</p>
			)}
			{action.status}
		</div>
	);
}

/** What became of the note of a statement a correction has replaced. */
export function ReplacedNote({
	statement,
	organizationId,
	labels,
}: {
	statement: StatementDetail;
	organizationId: string | null;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.corrections.creditNote");
	const text = useLocumText(labels);
	const { credit } = statement.feeNote;
	if (!credit) return <Notice role="none">{t("superseded")}</Notice>;
	return (
		<>
			<p className="text-body text-ink">
				{t("cancelled", {
					number: feeNoteNumber(credit.number),
					date: text.shortDay(credit.issuedOn),
				})}
			</p>
			<div>
				<a
					href={documentHref(`credit-notes/${statement.id}`, organizationId)}
					className={buttonClass("ink")}
					download
				>
					{t("download")}
				</a>
			</div>
		</>
	);
}

/** The notes and credit notes issued on the statements this one follows, or that follow it. */
export function OtherDocuments({
	documents,
	organizationId,
	labels,
}: {
	documents: FeeNotes["others"];
	organizationId: string | null;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.corrections.creditNote");
	const text = useLocumText(labels);
	if (documents.length === 0) return null;
	return (
		<div className="flex flex-col gap-2">
			<h3 className="type-subtitle text-ink">{t("others")}</h3>
			<ul className="flex flex-col">
				{documents.map((item) => (
					<li key={item.id}>
						<a
							href={documentHref(
								`${item.kind === "credit" ? "credit-notes" : "fee-notes"}/${item.statementId}`,
								organizationId,
							)}
							className="link inline-flex min-h-11 items-center"
							download
						>
							{t(item.kind === "credit" ? "creditItem" : "noteItem", {
								number: feeNoteNumber(item.number),
								date: text.shortDay(item.issuedOn),
								about: item.aboutNumber ? feeNoteNumber(item.aboutNumber) : "",
							})}
						</a>
					</li>
				))}
			</ul>
		</div>
	);
}
