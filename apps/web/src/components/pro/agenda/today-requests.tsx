"use client";

import { Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import {
	type AgendaEntry,
	errorCode,
	useAgendaFormat,
	useAgendaRefresh,
	usePatientName,
} from "./agenda-shared";

/**
 * The requests waiting for an answer, soonest first, each with accept and decline. The first
 * request's "accept" is the page's next step, the accent; the others' are secondary.
 */
export function TodayRequests({
	organizationOf,
	requests,
	timeZone,
	where,
	onNotice,
}: {
	/** Whose agenda an entry is in: the practice's own, or one a structure runs. */
	organizationOf: (entry: AgendaEntry) => string;
	requests: readonly AgendaEntry[];
	timeZone: string;
	where: (entry: AgendaEntry) => string | null;
	onNotice: (notice: { tone: "success" | "error"; text: string }) => void;
}) {
	const t = useTranslations("Agenda.today");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const refresh = useAgendaRefresh();
	const format = useAgendaFormat(timeZone);
	const patientName = usePatientName();
	const decide = useMutation(trpc.agenda.decide.mutationOptions());

	const answer = (entry: AgendaEntry, decision: "approve" | "decline") =>
		decide.mutate(
			{ organizationId: organizationOf(entry), appointmentId: entry.id, decision },
			{
				onSuccess: () => {
					onNotice({
						tone: "success",
						text: decision === "approve" ? t("requests.approved") : t("requests.declined"),
					});
					void refresh();
				},
				onError: (error) =>
					onNotice({
						tone: "error",
						text:
							errorCode(error) === "TRANSITION_REFUSED" ? tCommon("refused") : tCommon("failed"),
					}),
			},
		);
	const pendingFor = (entry: AgendaEntry, decision: "approve" | "decline") =>
		decide.isPending &&
		decide.variables?.appointmentId === entry.id &&
		decide.variables.decision === decision;

	return (
		<ul className="flex flex-col gap-6">
			{requests.map((entry, index) => (
				<li key={entry.id} className="flex flex-wrap items-center justify-between gap-4">
					<span className="flex flex-col">
						<span className="font-semibold text-ink">
							{format.dateTime(entry.startsAt)} · {patientName(entry)}
						</span>
						<span className="text-meta text-ink-muted">
							{[entry.typeName, where(entry)].filter(Boolean).join(" · ")}
							{entry.expiresAt
								? ` · ${t("requests.deadline", { date: format.dateTime(entry.expiresAt) })}`
								: ""}
							{entry.busyElsewhere ? ` · ${tCommon("busyElsewhereShort")}` : ""}
						</span>
					</span>
					<span className="flex flex-wrap gap-3">
						<Button
							intent={index === 0 ? "stamp" : "ink"}
							isPending={pendingFor(entry, "approve")}
							onPress={() => answer(entry, "approve")}
						>
							{t("requests.approve")}
						</Button>
						<Button
							intent="ink"
							isPending={pendingFor(entry, "decline")}
							onPress={() => answer(entry, "decline")}
						>
							{t("requests.decline")}
						</Button>
					</span>
				</li>
			))}
		</ul>
	);
}
