"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Button, Dialog, FieldList, FieldRow, Notice, TextAreaField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPC } from "~/trpc/client";
import { VideoCallEntry } from "../teleconsultation/video-call-entry";
import {
	type AgendaEntry,
	errorCode,
	useAgendaFormat,
	useAgendaRefresh,
	useHomeVisitLabel,
	usePatientName,
} from "./agenda-shared";
import { MessageThread } from "./message-thread";

/**
 * One entry: details, then what can be done with it now (accept or decline a request, mark a
 * no-show after the start, cancel with an optional message to the patient, remove a block).
 */
export function EntryDialog({
	organizationId,
	entry,
	timeZone,
	isOpen,
	onOpenChange,
	nowMs,
}: {
	organizationId: string;
	entry: AgendaEntry;
	timeZone: string;
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	nowMs: number;
}) {
	const t = useTranslations("Agenda.entry");
	const tCommon = useTranslations("Agenda.common");
	const tMessages = useTranslations("PatientMessages.agenda");
	const tVideo = useTranslations("Teleconsultation.place");
	const trpc = useTRPC();
	const refresh = useAgendaRefresh();
	const patientName = usePatientName();
	const homeVisit = useHomeVisitLabel();
	const when = useAgendaFormat(timeZone);
	const [message, setMessage] = useState("");
	const [confirming, setConfirming] = useState(false);
	const [showsMessages, setShowsMessages] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const cancel = useMutation(trpc.agenda.cancel.mutationOptions());
	const decide = useMutation(trpc.agenda.decide.mutationOptions());
	const noShow = useMutation(trpc.agenda.noShow.mutationOptions());
	const isBlock = entry.kind === "block";
	const active = entry.status === "confirmed" || entry.status === "pending";
	const started = entry.startsAt.getTime() <= nowMs;

	const settle = {
		onSuccess: () => {
			void refresh();
			onOpenChange(false);
		},
		onError: (error: unknown) =>
			setProblem(
				errorCode(error) === "TRANSITION_REFUSED" ? tCommon("refused") : tCommon("failed"),
			),
	};

	const title = isBlock
		? tCommon("block")
		: `${entry.typeName ?? tCommon("patient")} · ${patientName(entry)}`;

	return (
		<Dialog title={title} closeLabel={tCommon("close")} isOpen={isOpen} onOpenChange={onOpenChange}>
			<div className="flex flex-col gap-5">
				<FieldList>
					<FieldRow
						label={t("when")}
						value={`${when.day(entry.startsAt)}, ${tCommon("timeRange", {
							start: when.time(entry.startsAt),
							end: when.time(entry.endsAt),
						})}`}
						emptyLabel="—"
					/>
					{isBlock ? null : (
						<>
							<FieldRow label={t("type")} value={entry.typeName} emptyLabel="—" />
							<FieldRow label={t("patient")} value={patientName(entry)} emptyLabel="—" />
							{entry.location === "home" ? (
								<>
									<FieldRow label={t("place")} value={homeVisit(entry)} emptyLabel="—" />
									<FieldRow
										label={t("address")}
										value={
											entry.patient?.home?.street ? (
												<span className="whitespace-pre-line">{entry.patient.home.street}</span>
											) : null
										}
										emptyLabel={t("noAddress")}
									/>
								</>
							) : null}
							{entry.video ? (
								<FieldRow label={t("place")} value={tVideo("byVideo")} emptyLabel="—" />
							) : null}
							<FieldRow
								label={t("phone")}
								value={
									entry.patient?.phone ? (
										<a href={`tel:${entry.patient.phone}`} className="link">
											{formatPhoneFr(entry.patient.phone)}
										</a>
									) : null
								}
								emptyLabel={tCommon("noPhone")}
							/>
							<FieldRow
								label={t("email")}
								value={entry.patient?.email ?? null}
								emptyLabel={tCommon("noEmail")}
							/>
							<FieldRow
								label={t("status")}
								value={tCommon(`status.${entry.status}`)}
								emptyLabel="—"
							/>
							<FieldRow
								label={t("source")}
								value={tCommon(`source.${entry.source as "online" | "practice" | "phone"}`)}
								emptyLabel="—"
							/>
						</>
					)}
				</FieldList>
				<div className="flex flex-wrap gap-2">
					{entry.patient?.isNew ? <Badge>{tCommon("newPatient")}</Badge> : null}
					{entry.patient?.email && !entry.patient.emailConfirmed ? (
						<Badge>{tCommon("emailUnconfirmed")}</Badge>
					) : null}
				</div>
				{entry.unreachable ? <Notice tone="error">{tCommon("unreachable")}</Notice> : null}
				{entry.busyElsewhere ? (
					<Notice tone="info" role="none">
						{tCommon("busyElsewhere")}
					</Notice>
				) : null}
				{entry.video && entry.status === "confirmed" ? (
					<VideoCallEntry organizationId={organizationId} appointmentId={entry.id} />
				) : null}
				{problem ? <Notice tone="error">{problem}</Notice> : null}

				{entry.status === "pending" && !isBlock ? (
					<div className="flex flex-wrap gap-3">
						<Button
							intent="stamp"
							isPending={decide.isPending && decide.variables?.decision === "approve"}
							onPress={() =>
								decide.mutate(
									{ organizationId, appointmentId: entry.id, decision: "approve" },
									settle,
								)
							}
						>
							{t("approve")}
						</Button>
						<Button
							intent="ink"
							isPending={decide.isPending && decide.variables?.decision === "decline"}
							onPress={() =>
								decide.mutate(
									{ organizationId, appointmentId: entry.id, decision: "decline" },
									settle,
								)
							}
						>
							{t("decline")}
						</Button>
					</div>
				) : null}

				{entry.status === "confirmed" && !isBlock && started ? (
					<div>
						<Button
							intent="ink"
							isPending={noShow.isPending}
							onPress={() => noShow.mutate({ organizationId, appointmentId: entry.id }, settle)}
						>
							{t("noShow")}
						</Button>
					</div>
				) : null}

				{active && isBlock ? (
					<div>
						<Button
							intent="ink"
							isPending={cancel.isPending}
							onPress={() => cancel.mutate({ organizationId, appointmentId: entry.id }, settle)}
						>
							{t("removeBlock")}
						</Button>
					</div>
				) : null}

				{entry.messages ? (
					showsMessages ? (
						<MessageThread organizationId={organizationId} appointmentId={entry.id} />
					) : (
						// Opened on demand: reading them is logged.
						<div>
							<Button intent="ink" onPress={() => setShowsMessages(true)}>
								{entry.messages.unread > 0
									? tMessages("openUnread", { count: entry.messages.unread })
									: tMessages("open")}
							</Button>
						</div>
					)
				) : null}

				{active && !isBlock ? (
					confirming ? (
						<div className="flex flex-col gap-4 pt-2">
							<p className="type-subtitle text-ink">{t("cancelTitle")}</p>
							<p className="text-body text-ink">{t("cancelBody")}</p>
							<TextAreaField
								label={t("message")}
								description={t("messageHint")}
								value={message}
								onChange={setMessage}
								maxLength={500}
							/>
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									isPending={cancel.isPending}
									onPress={() =>
										cancel.mutate(
											{
												organizationId,
												appointmentId: entry.id,
												message: message.trim() || null,
											},
											settle,
										)
									}
								>
									{t("confirmCancel")}
								</Button>
								<Button intent="ink" onPress={() => setConfirming(false)}>
									{tCommon("keep")}
								</Button>
							</div>
						</div>
					) : (
						<div>
							<Button intent="ink" onPress={() => setConfirming(true)}>
								{t("cancel")}
							</Button>
						</div>
					)
				) : null}
			</div>
		</Dialog>
	);
}
