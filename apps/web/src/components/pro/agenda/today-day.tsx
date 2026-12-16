"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import {
	type AgendaEntry,
	useAgendaFormat,
	useAgendaRefresh,
	usePatientName,
} from "./agenda-shared";

/**
 * Today's appointments and blocks in time order, a table named by the section's heading, with
 * the quick actions of each row (open it to cancel or remove, mark a no-show after its start).
 */
export function TodayDayTable({
	organizationOf,
	entries,
	timeZone,
	nowMs,
	where,
	onOpen,
	onNotice,
}: {
	/** Whose agenda an entry is in: the practice's own, or one a structure runs. */
	organizationOf: (entry: AgendaEntry) => string;
	entries: readonly AgendaEntry[];
	timeZone: string;
	nowMs: number;
	/** The entry's place, when it says more than the practice (a home visit, one of several places). */
	where: (entry: AgendaEntry) => string | null;
	onOpen: (entry: AgendaEntry) => void;
	onNotice: (notice: { tone: "success" | "error"; text: string }) => void;
}) {
	const t = useTranslations("Agenda.today");
	const tCommon = useTranslations("Agenda.common");
	const tMessages = useTranslations("PatientMessages.agenda");
	const trpc = useTRPC();
	const refresh = useAgendaRefresh();
	const format = useAgendaFormat(timeZone);
	const patientName = usePatientName();
	const noShow = useMutation(trpc.agenda.noShow.mutationOptions());

	return (
		<div className="overflow-x-auto">
			<DataTable aria-labelledby="today-day">
				<DataTableHeader>
					<DataTableHeaderCell>{t("day.columns.time")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("day.columns.entry")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("day.columns.status")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("day.columns.actions")}</DataTableHeaderCell>
				</DataTableHeader>
				<DataTableBody>
					{entries.map((entry) => {
						const isBlock = entry.kind === "block";
						const active = entry.status === "confirmed" || entry.status === "pending";
						const started = entry.startsAt.getTime() <= nowMs;
						return (
							<DataTableRow key={entry.id}>
								<DataTableCell className="whitespace-nowrap tabular">
									{tCommon("timeRange", {
										start: format.time(entry.startsAt),
										end: format.time(entry.endsAt),
									})}
								</DataTableCell>
								<DataTableCell>
									{isBlock ? (
										<span className="font-semibold">{tCommon("block")}</span>
									) : (
										<span className="flex flex-col">
											<span className="font-semibold">{patientName(entry)}</span>
											<span className="text-meta text-ink-muted">
												{[entry.typeName, where(entry)].filter(Boolean).join(" · ")}
											</span>
										</span>
									)}
								</DataTableCell>
								<DataTableCell>
									{isBlock ? "" : tCommon(`status.${entry.status}`)}
									{entry.busyElsewhere ? `, ${tCommon("busyElsewhereShort")}` : ""}
									{entry.messages?.unread ? `, ${tMessages("unread")}` : ""}
								</DataTableCell>
								<DataTableCell>
									<span className="flex flex-wrap gap-x-1">
										{active ? (
											<Button intent="quiet" onPress={() => onOpen(entry)}>
												{isBlock ? tCommon("block") : t("actions.cancel")}
											</Button>
										) : null}
										{!active && entry.messages ? (
											<Button intent="quiet" onPress={() => onOpen(entry)}>
												{tMessages("open")}
											</Button>
										) : null}
										{!isBlock && entry.status === "confirmed" && started ? (
											<Button
												intent="quiet"
												isPending={noShow.isPending && noShow.variables?.appointmentId === entry.id}
												onPress={() =>
													noShow.mutate(
														{ organizationId: organizationOf(entry), appointmentId: entry.id },
														{
															onSuccess: () => {
																onNotice({ tone: "success", text: t("actions.noShowDone") });
																void refresh();
															},
															onError: () => onNotice({ tone: "error", text: tCommon("failed") }),
														},
													)
												}
											>
												{t("actions.noShow")}
											</Button>
										) : null}
									</span>
								</DataTableCell>
							</DataTableRow>
						);
					})}
				</DataTableBody>
			</DataTable>
		</div>
	);
}
