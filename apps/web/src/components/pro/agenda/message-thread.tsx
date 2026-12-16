"use client";

import { PATIENT_MESSAGE_MAX_LENGTH } from "@apercura/core/booking";
import { Button, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { MessageForm, MessageList } from "~/components/message-parts";
import { Link } from "~/i18n/navigation";
import { instantToLocalDate } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, errorCode, useAgendaFormat } from "./agenda-shared";

/**
 * The messages with the patient of one appointment, in its dialog in the agenda or on a page of
 * their own. Read once, not watched: each reading is an entry of the access log.
 */
export function MessageThread({
	organizationId,
	appointmentId,
	withAppointment = false,
	structureId,
}: {
	organizationId: string;
	appointmentId: string;
	/** Says whose appointment it is, where nothing around does. */
	withAppointment?: boolean;
	/** Read as the team of the structure that runs the agenda: its link opens that one. */
	structureId?: string | undefined;
}) {
	const t = useTranslations("PatientMessages.thread");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const query = useQuery({
		...trpc.agenda.messages.get.queryOptions({ organizationId, appointmentId }),
		refetchOnWindowFocus: false,
	});
	const send = useMutation(trpc.agenda.messages.send.mutationOptions());
	const setClosed = useMutation(trpc.agenda.messages.setClosed.mutationOptions());
	const { mutate: markRead } = useMutation(
		trpc.agenda.messages.read.mutationOptions({
			onSuccess: () => {
				for (const queryKey of [
					trpc.agenda.list.pathKey(),
					trpc.agenda.messages.list.pathKey(),
					trpc.agenda.messages.unread.pathKey(),
					trpc.notifications.unread.pathKey(),
					trpc.notifications.list.pathKey(),
				]) {
					void queryClient.invalidateQueries({ queryKey });
				}
			},
		}),
	);

	const thread = query.data;
	const latest = thread?.messages.at(-1)?.number ?? 0;
	const readUpTo = thread?.readUpTo ?? 0;
	const told = useRef(0);
	useEffect(() => {
		if (latest <= Math.max(readUpTo, told.current)) return;
		told.current = latest;
		markRead({ organizationId, appointmentId, upTo: latest });
	}, [latest, readUpTo, organizationId, appointmentId, markRead]);

	const format = useAgendaFormat(thread?.timeZone ?? "Europe/Paris");

	if (query.isPending) {
		return <SkeletonText lines={4} label={t("heading")} />;
	}
	if (!thread) {
		return errorCode(query.error) === "NOT_FOUND" ? (
			<p className="max-w-[65ch] text-body text-ink">{t("unknown")}</p>
		) : (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}

	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.agenda.messages.pathKey() });
	const fail = (error: unknown) => {
		setResult({
			tone: "error",
			text: errorCode(error) === "MESSAGES_CLOSED" ? t("refused") : tCommon("failed"),
		});
		// What is printed may be out of date: a colleague may have closed it.
		void refresh();
	};
	const onSend = async (text: string) => {
		setResult(null);
		try {
			await send.mutateAsync({ organizationId, appointmentId, text });
		} catch (error) {
			fail(error);
			return false;
		}
		setResult({ tone: "success", text: t("sent") });
		void refresh();
		return true;
	};
	const toggleClosed = (closed: boolean) =>
		setClosed.mutate(
			{ organizationId, appointmentId, closed },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t(closed ? "closedNow" : "reopenedNow") });
					void refresh();
				},
				onError: fail,
			},
		);
	const patient =
		[thread.patient.firstName, thread.patient.lastName].filter(Boolean).join(" ") ||
		tCommon("patient");

	return (
		<section aria-label={t("heading")} className="flex max-w-3xl flex-col gap-5">
			{withAppointment ? (
				<div className="flex flex-col gap-1">
					<p className="text-lead text-ink">
						{patient} · {format.dateTime(thread.startsAt)}
					</p>
					<p>
						<Link
							href={
								structureId
									? { pathname: "/pro/structures/[id]/agenda", params: { id: structureId } }
									: {
											pathname: PRO_ROUTES.agenda,
											query: {
												jour: instantToLocalDate(
													thread.startsAt.getTime(),
													thread.timeZone,
												).toString(),
											},
										}
							}
							className="link inline-flex min-h-11 items-center"
						>
							{t("inAgenda")}
						</Link>
					</p>
				</div>
			) : (
				<h3 className="type-subtitle text-ink">{t("heading")}</h3>
			)}
			{thread.patientsMayWrite || thread.state === "over" ? null : (
				<p className="max-w-[65ch] text-body text-ink">{t("oneWay")}</p>
			)}
			{thread.state === "open" ? (
				<MessageForm
					labels={{
						field: t("field"),
						hint: t("hint", { max: PATIENT_MESSAGE_MAX_LENGTH }),
						invalid: t("invalid", { max: PATIENT_MESSAGE_MAX_LENGTH }),
						send: t("send"),
						sending: t("sending"),
					}}
					isPending={send.isPending}
					onSend={onSend}
				/>
			) : thread.state === "off" ? null : (
				<p className="max-w-[65ch] text-body text-ink">{t(`state.${thread.state}`)}</p>
			)}
			{thread.state === "over" ? null : (
				<div>
					<Button
						intent="quiet"
						className="-mx-3"
						isPending={setClosed.isPending}
						onPress={() => toggleClosed(thread.state !== "closed")}
					>
						{t(thread.state === "closed" ? "reopen" : "close")}
					</Button>
				</div>
			)}
			<ActionStatus result={result} className="min-h-0" />
			{thread.messages.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<MessageList
					label={t("listLabel")}
					timeZone={thread.timeZone}
					messages={thread.messages.map(({ number, side, author, text, at }) => ({
						number,
						who: side === "patient" ? patient : (author ?? t("practice")),
						text,
						at,
					}))}
				/>
			)}
		</section>
	);
}
