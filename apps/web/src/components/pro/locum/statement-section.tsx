"use client";

import { LOCUM_PARTIES, type LocumParty, otherParty } from "@apercura/core/locum";
import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Form,
	Notice,
	Radio,
	RadioGroup,
	SkeletonText,
} from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useLocumText } from "./locum-shared";
import {
	type EngagementStatements,
	StatementBadge,
	useAmounts,
	useStatementAction,
	useStatementApi,
	useStatementKey,
} from "./statement-shared";
import { WorkedDays } from "./worked-days";

type Names = Record<LocumParty, string>;

/** The statements of a replacement, on its page: who collects the fees, then each period's. */
export function StatementSection({
	engagementId,
	organizationId,
	names,
	labels,
	canEngage,
}: {
	engagementId: string;
	/** Set on the practice's side. */
	organizationId: string | null;
	names: Names;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.statements.section");
	const tCommon = useTranslations("Agenda.common");
	const tLocum = useTranslations("Locum.common");
	const api = useStatementApi(organizationId);
	const key = useStatementKey();
	const query = useQuery({
		queryKey: key("engagement", organizationId, engagementId),
		queryFn: () => api.ofEngagement({ engagementId }),
	});
	const { data } = query;
	// Nothing to settle here, and nothing was: cancelled before it began, or nobody is left to agree.
	if (data?.status === "cancelled" && data.statements.length === 0 && !data.workedDays) return null;
	return (
		<section aria-labelledby="locum-statements" className="flex flex-col gap-6">
			<div className="flex flex-col gap-2">
				<h2 id="locum-statements" className="type-title text-ink">
					{t("heading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t("intro")}</p>
			</div>
			{data ? (
				<Statements
					data={data}
					engagementId={engagementId}
					organizationId={organizationId}
					names={names}
					labels={labels}
					canEngage={canEngage}
				/>
			) : query.isError ? (
				<Notice tone="error">
					{tLocum("loadFailed")}{" "}
					<Button intent="quiet" onPress={() => void query.refetch()}>
						{tCommon("retry")}
					</Button>
				</Notice>
			) : (
				<SkeletonText lines={4} label={t("heading")} />
			)}
		</section>
	);
}

function Statements({
	data,
	engagementId,
	organizationId,
	names,
	labels,
	canEngage,
}: {
	data: EngagementStatements;
	engagementId: string;
	organizationId: string | null;
	names: Names;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.statements.section");
	const tNote = useTranslations("Locum.statements");
	const text = useLocumText(labels);
	const format = useFormatter();
	const { money } = useAmounts();
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const router = useRouter();
	const [choosing, setChoosing] = useState(false);
	const { collectedBy, side } = data;
	const open = data.settleable;
	const writer = collectedBy === side;
	/** "November 2026", or the whole replacement. */
	const periodName = (month: string | null) =>
		month === null
			? t("wholeEngagement")
			: format.dateTime(new Date(`${month}-15T12:00:00Z`), {
					timeZone: "UTC",
					month: "long",
					year: "numeric",
				});
	const create = async (month: string | null) => {
		const created = await action.run(() => api.create({ engagementId, month }));
		if (created) {
			router.push({ pathname: "/pro/remplacements/releves/[id]", params: { id: created.id } });
		}
	};

	return (
		<div className="flex flex-col gap-6">
			{data.workedDays ? (
				<WorkedDays
					engagementId={engagementId}
					organizationId={organizationId}
					data={data.workedDays}
					otherName={names[otherParty(side)]}
					labels={labels}
					canEngage={canEngage}
				/>
			) : null}
			{open && canEngage && (choosing || !collectedBy) ? (
				<CollectorForm
					data={data}
					names={names}
					isPending={action.isPending}
					onClose={collectedBy ? () => setChoosing(false) : undefined}
					onSave={async (chosen) => {
						const saved = await action.run(
							async () => {
								await api.setCollector({ engagementId, collectedBy: chosen });
								return true;
							},
							{ done: t("collector.saved") },
						);
						if (saved) setChoosing(false);
					}}
				/>
			) : collectedBy ? (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<p className="text-body text-ink">
						{t("collector.is", { name: names[collectedBy] })}{" "}
						{writer
							? t("collector.youWrite")
							: t("collector.theyWrite", { name: names[otherParty(side)] })}
					</p>
					{open && canEngage && !data.collectorLocked ? (
						<Button intent="quiet" onPress={() => setChoosing(true)}>
							{t("collector.change")}
						</Button>
					) : null}
				</div>
			) : open ? (
				<p className="text-body text-ink">{t("collector.unknown")}</p>
			) : null}

			{data.statements.length > 0 ? (
				<DataTable stacked caption={t("caption")} captionHidden>
					<DataTableHeader>
						<DataTableHeaderCell>{t("columns.period")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.due")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{data.statements.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>
									<span className="flex flex-col">
										<Link
											href={{
												pathname: "/pro/remplacements/releves/[id]",
												params: { id: item.id },
											}}
											className="link"
										>
											{text.period(item.startsOn, item.endsOn)}
										</Link>
										{item.correction ? (
											<span className="text-meta text-ink-muted">{t("correction")}</span>
										) : null}
									</span>
								</DataTableCell>
								<DataTableCell label={t("columns.status")}>
									<StatementBadge status={item.status} />
								</DataTableCell>
								<DataTableCell label={t("columns.due")}>
									{item.dueCents === null
										? t("notSent")
										: item.dueFrom
											? tNote("due", {
													from: names[item.dueFrom],
													to: names[otherParty(item.dueFrom)],
													amount: money(item.dueCents),
												})
											: tNote("nothingDue")}
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			) : null}

			{open && writer && data.periods.length > 0 ? (
				<div className="flex flex-col gap-3">
					<h3 className="type-subtitle text-ink">{t("create.heading")}</h3>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("create.hint")}</p>
					<ul className="flex flex-wrap gap-3">
						{data.periods.map((period) => (
							<li key={period.month ?? "all"}>
								<Button
									intent="ink"
									isDisabled={!period.started}
									isPending={action.isPending}
									onPress={() => void create(period.month)}
								>
									{period.started
										? periodName(period.month)
										: t("create.later", {
												period: periodName(period.month),
												date: text.shortDay(period.from),
											})}
								</Button>
							</li>
						))}
					</ul>
				</div>
			) : null}
			{open && collectedBy && !writer && data.statements.length === 0 ? (
				<p className="text-body text-ink">{t("waitingForThem", { name: names[collectedBy] })}</p>
			) : null}
			{action.status}
		</div>
	);
}

function CollectorForm({
	data,
	names,
	isPending,
	onSave,
	onClose,
}: {
	data: EngagementStatements;
	names: Names;
	isPending: boolean;
	onSave: (chosen: LocumParty) => Promise<void>;
	/** Absent while nobody chose yet: there is nothing to go back to. */
	onClose?: () => void;
}) {
	const t = useTranslations("Locum.statements.section.collector");
	const tCommon = useTranslations("Agenda.common");
	const [chosen, setChosen] = useState<LocumParty | null>(data.collectedBy);
	const [submitted, setSubmitted] = useState(false);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (chosen) void onSave(chosen);
	};
	return (
		<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
			<RadioGroup
				label={t("question")}
				description={
					data.usualCollector ? t("usual", { name: names[data.usualCollector] }) : t("noUsual")
				}
				value={chosen}
				onChange={(value) => setChosen(value as LocumParty)}
				isInvalid={submitted && !chosen}
				errorMessage={t("required")}
			>
				{LOCUM_PARTIES.map((party) => (
					<Radio key={party} value={party}>
						{t(`party.${party}`, { name: names[party] })}
					</Radio>
				))}
			</RadioGroup>
			<div className="flex flex-wrap gap-3">
				<Button intent="stamp" type="submit" isPending={isPending}>
					{t("save")}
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
