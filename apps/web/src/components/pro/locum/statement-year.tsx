"use client";

import { DAS2_THRESHOLD_CENTS } from "@apercura/core/locum";
import {
	buttonClass,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Fact,
	FactList,
	Notice,
} from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type ReactNode, useId } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useLocumText } from "./locum-shared";
import {
	documentHref,
	StatementBadge,
	type StatementYearData,
	useAmounts,
} from "./statement-shared";

/** One side's statements: what waits for it, then a year of accepted ones and their totals. */
export function StatementYear({
	data,
	side,
	organizationId,
	labels,
}: {
	data: StatementYearData;
	side: "locum" | "practice";
	/** Set on the practice's side. */
	organizationId: string | null;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.statements.year");
	const text = useLocumText(labels);
	const { money } = useAmounts();
	const { year, years, waiting, statements, totals, paid, received, billing } = data;
	const cote = side === "locum" ? "remplacant" : "cabinet";
	const link = (id: string, children: ReactNode) => (
		<Link href={{ pathname: "/pro/remplacements/releves/[id]", params: { id } }} className="link">
			{children}
		</Link>
	);
	return (
		<div className="flex flex-col gap-12">
			<section aria-labelledby="statements-waiting" className="flex flex-col gap-4">
				<h2 id="statements-waiting" className="type-title text-ink">
					{t("waiting.heading")}
				</h2>
				{waiting.length === 0 ? (
					<p className="max-w-[65ch] text-body text-ink">{t("waiting.none")}</p>
				) : (
					<ul className="flex flex-col divide-y divide-rule-soft">
						{waiting.map((item) => (
							<li
								key={item.id}
								className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3"
							>
								<span className="flex flex-col">
									{link(item.id, text.period(item.startsOn, item.endsOn))}
									<span className="text-meta text-ink-muted">{item.otherName}</span>
								</span>
								<StatementBadge status={item.status} />
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-labelledby="statements-year" className="flex flex-col gap-6">
				<div className="flex flex-col gap-2">
					<h2 id="statements-year" className="type-title text-ink">
						{t("heading", { year: String(year) })}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">{t("intro")}</p>
				</div>
				{years.length > 1 ? (
					<nav aria-label={t("yearsLabel")}>
						<ul className="flex flex-wrap gap-3">
							{years.map((item) => (
								<li key={item}>
									<Link
										href={{
											pathname: PRO_ROUTES.locumStatements,
											query: { cote, annee: String(item) },
										}}
										aria-current={item === year ? "page" : undefined}
										className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-field border border-rule-soft px-4 tabular text-ink no-underline hover:border-ink aria-[current]:border-2 aria-[current]:border-ink aria-[current]:font-semibold"
									>
										{String(item)}
									</Link>
								</li>
							))}
						</ul>
					</nav>
				) : null}
				{statements.length === 0 ? (
					<p className="max-w-[65ch] text-body text-ink">{t("none", { year: String(year) })}</p>
				) : (
					<>
						<FactList missing={(missing) => missing}>
							<Fact
								label={t("fees")}
								value={<span className="tabular">{money(totals.feesCents)}</span>}
							/>
							{totals.travelCents > 0 ? (
								<Fact
									label={t("travel")}
									value={<span className="tabular">{money(totals.travelCents)}</span>}
								/>
							) : null}
							<Fact
								label={t("own")}
								value={<span className="tabular">{money(totals.ownCents)}</span>}
							/>
						</FactList>
						<DataTable stacked aria-labelledby="statements-year">
							<DataTableHeader>
								<DataTableHeaderCell>{t("columns.period")}</DataTableHeaderCell>
								<DataTableHeaderCell>{t("columns.accepted")}</DataTableHeaderCell>
								<DataTableHeaderCell>{t("columns.note")}</DataTableHeaderCell>
								<DataTableHeaderCell align="end">{t("columns.fees")}</DataTableHeaderCell>
								<DataTableHeaderCell align="end">{t("columns.due")}</DataTableHeaderCell>
							</DataTableHeader>
							<DataTableBody>
								{statements.map((item) => (
									<DataTableRow key={item.id}>
										<DataTableCell>
											<span className="flex flex-col">
												{link(item.id, text.period(item.startsOn, item.endsOn))}
												<span className="text-meta text-ink-muted">{item.otherName}</span>
											</span>
										</DataTableCell>
										<DataTableCell label={t("columns.accepted")}>
											{text.shortDay(item.countedOn)}
										</DataTableCell>
										<DataTableCell label={t("columns.note")}>
											{item.noteNumber ? feeNoteNumber(item.noteNumber) : t("noNote")}
										</DataTableCell>
										<DataTableCell
											label={t("columns.fees")}
											align="end"
											className="max-md:text-start"
										>
											<span className="tabular">{money(item.feesCents + item.travelCents)}</span>
										</DataTableCell>
										<DataTableCell
											label={t("columns.due")}
											align="end"
											className="max-md:text-start"
										>
											<span className="flex flex-col">
												<span className="tabular">{money(item.dueCents)}</span>
												{item.dueFrom ? (
													<span className="text-meta text-ink-muted">
														{t(item.dueFrom === side ? "youOwe" : "owedToYou")}
													</span>
												) : null}
											</span>
										</DataTableCell>
									</DataTableRow>
								))}
							</DataTableBody>
						</DataTable>
						<div>
							<a
								href={documentHref("statements-export", organizationId, { year: String(year) })}
								className={buttonClass("ink")}
								download
							>
								{t("export")}
							</a>
						</div>
					</>
				)}
			</section>

			{billing.documents.length > 0 ? (
				<IssuedInYear
					billing={billing}
					year={year}
					organizationId={organizationId}
					labels={labels}
				/>
			) : null}

			{paid.length > 0 ? (
				<Totals
					title={t("paid.heading", { year: String(year) })}
					intro={t("paid.intro")}
					rows={paid}
				>
					{paid.some((row) => row.aboveThreshold) ? (
						<Notice role="none" title={t("das2.title")}>
							{t("das2.above", { amount: money(DAS2_THRESHOLD_CENTS) })}
						</Notice>
					) : null}
					<p className="max-w-[65ch] text-meta text-ink-muted">
						{t("das2.hint", { amount: money(DAS2_THRESHOLD_CENTS) })}
					</p>
				</Totals>
			) : null}
			{received.length > 0 ? (
				<Totals
					title={t("received.heading", { year: String(year) })}
					intro={t("received.intro")}
					rows={received}
				/>
			) : null}
		</div>
	);
}

/** One total a person, the largest first. */
function Totals({
	title,
	intro,
	rows,
	children,
}: {
	title: string;
	intro: string;
	rows: StatementYearData["paid"];
	children?: ReactNode;
}) {
	const t = useTranslations("Locum.statements.year");
	const { money } = useAmounts();
	const id = useId();
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<h2 id={id} className="type-title text-ink">
					{title}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{intro}</p>
			</div>
			<DataTable stacked aria-labelledby={id}>
				<DataTableHeader>
					<DataTableHeaderCell>{t("columns.person")}</DataTableHeaderCell>
					<DataTableHeaderCell align="end">{t("columns.statements")}</DataTableHeaderCell>
					<DataTableHeaderCell align="end">{t("columns.total")}</DataTableHeaderCell>
				</DataTableHeader>
				<DataTableBody>
					{rows.map((row) => (
						<DataTableRow key={row.key}>
							<DataTableCell rowHeader>{row.name}</DataTableCell>
							<DataTableCell
								label={t("columns.statements")}
								align="end"
								className="max-md:text-start"
							>
								<span className="tabular">{row.statements}</span>
							</DataTableCell>
							<DataTableCell label={t("columns.total")} align="end" className="max-md:text-start">
								<span className="tabular">{money(row.cents)}</span>
							</DataTableCell>
						</DataTableRow>
					))}
				</DataTableBody>
			</DataTable>
			{children}
		</section>
	);
}

/** The fee notes and credit notes issued in the year, and what is left of them once netted. */
function IssuedInYear({
	billing,
	year,
	organizationId,
	labels,
}: {
	billing: StatementYearData["billing"];
	year: number;
	organizationId: string | null;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.corrections.year");
	const text = useLocumText(labels);
	const { money } = useAmounts();
	const { documents, mineCents, theirsCents } = billing;
	return (
		<section aria-labelledby="documents-year" className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<h2 id="documents-year" className="type-title text-ink">
					{t("heading", { year: String(year) })}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t("intro")}</p>
			</div>
			<FactList missing={(missing) => missing}>
				{documents.some((item) => item.mine) ? (
					<Fact label={t("mine")} value={<span className="tabular">{money(mineCents)}</span>} />
				) : null}
				{documents.some((item) => !item.mine) ? (
					<Fact label={t("theirs")} value={<span className="tabular">{money(theirsCents)}</span>} />
				) : null}
			</FactList>
			<DataTable stacked aria-labelledby="documents-year">
				<DataTableHeader>
					<DataTableHeaderCell>{t("columns.document")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("columns.issuedOn")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("columns.issuer")}</DataTableHeaderCell>
					<DataTableHeaderCell align="end">{t("columns.amount")}</DataTableHeaderCell>
				</DataTableHeader>
				<DataTableBody>
					{documents.map((item) => (
						<DataTableRow key={item.id}>
							<DataTableCell>
								<span className="flex flex-col">
									<Link
										href={{
											pathname: "/pro/remplacements/releves/[id]",
											params: { id: item.statementId },
										}}
										className="link"
									>
										{t(item.kind, { number: feeNoteNumber(item.number) })}
									</Link>
									{item.aboutNumber ? (
										<span className="text-meta text-ink-muted">
											{t(item.kind === "credit" ? "cancels" : "replaces", {
												number: feeNoteNumber(item.aboutNumber),
											})}
										</span>
									) : null}
								</span>
							</DataTableCell>
							<DataTableCell label={t("columns.issuedOn")}>
								{text.shortDay(item.issuedOn)}
							</DataTableCell>
							<DataTableCell label={t("columns.issuer")}>{item.issuerName}</DataTableCell>
							<DataTableCell label={t("columns.amount")} align="end" className="max-md:text-start">
								<span className="tabular">{money(item.cents)}</span>
							</DataTableCell>
						</DataTableRow>
					))}
				</DataTableBody>
			</DataTable>
			<div>
				<a
					href={documentHref("billing-export", organizationId, { year: String(year) })}
					className={buttonClass("ink")}
					download
				>
					{t("export")}
				</a>
			</div>
		</section>
	);
}
