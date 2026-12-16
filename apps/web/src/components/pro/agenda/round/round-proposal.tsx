"use client";

import { Button, Checkbox, Form, Notice } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode, useAgendaFormat } from "../agenda-shared";
import { type Round, useDuration, useStopName } from "./round-shared";

type Proposal = NonNullable<inferRouterOutputs<AppRouter>["homeRounds"]["proposal"]>;
type Result = { tone: "success" | "error"; text: string } | null;

interface Day {
	organizationId: string;
	calendarId: string;
	date: string;
}

/**
 * A shorter order for the day, asked for and confirmed by the practice: nothing moves until each
 * new time is ticked and the form sent.
 */
export function RoundProposal({
	day,
	round,
	isSaving,
	onMoved,
}: {
	day: Day;
	round: Round;
	/** A visit just marked is not in `round` yet. */
	isSaving: boolean;
	onMoved: () => Promise<unknown>;
}) {
	const t = useTranslations("HomeRounds.proposal");
	const tPage = useTranslations("HomeRounds.page");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [proposal, setProposal] = useState<Proposal | null>(null);
	const [isAsking, setAsking] = useState(false);
	const [result, setResult] = useState<Result>(null);

	const ask = async () => {
		setProposal(null);
		setResult(null);
		if (!round.stops.some((stop) => stop.canMove && stop.movable)) {
			setResult({ tone: "error", text: t("noneMarked") });
			return;
		}
		setAsking(true);
		try {
			const answer = await queryClient.fetchQuery({
				...trpc.homeRounds.proposal.queryOptions(day),
				staleTime: 0,
			});
			setProposal(answer);
			if (!answer) setResult({ tone: "success", text: t("none") });
		} catch {
			setResult({ tone: "error", text: tPage("failed") });
		} finally {
			setAsking(false);
		}
	};

	return (
		<section aria-labelledby="round-proposal" className="flex flex-col gap-4 print:hidden">
			<h2 id="round-proposal" className="type-title text-ink">
				{t("heading")}
			</h2>
			<p className="max-w-[65ch] text-body text-ink">{t("lead")}</p>
			<div>
				<Button intent="ink" isPending={isAsking || isSaving} onPress={() => void ask()}>
					{t("ask")}
				</Button>
			</div>
			{proposal ? (
				<ProposalForm
					key={proposal.moves.map((move) => move.appointmentId).join()}
					day={day}
					round={round}
					proposal={proposal}
					onResult={setResult}
					onMoved={async () => {
						setProposal(null);
						await onMoved();
					}}
				/>
			) : null}
			<ActionStatus result={result} />
		</section>
	);
}

function ProposalForm({
	day,
	round,
	proposal,
	onResult,
	onMoved,
}: {
	day: Day;
	round: Round;
	proposal: Proposal;
	onResult: (result: Result) => void;
	onMoved: () => Promise<unknown>;
}) {
	const t = useTranslations("HomeRounds.proposal");
	const tPage = useTranslations("HomeRounds.page");
	const trpc = useTRPC();
	const legend = useId();
	const format = useAgendaFormat(round.timeZone);
	const duration = useDuration();
	const stopName = useStopName();
	const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
	const [isRefused, setRefused] = useState(false);
	const move = useMutation(trpc.homeRounds.move.mutationOptions());
	const rows = proposal.moves.flatMap((change) => {
		const stop = round.stops.find(({ id }) => id === change.appointmentId);
		return stop ? [{ stop, startsAt: change.startsAt }] : [];
	});

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		const confirmed = rows.filter(({ stop }) => ticked.has(stop.id));
		setRefused(confirmed.length === 0);
		if (confirmed.length === 0) return;
		onResult(null);
		move.mutate(
			{
				organizationId: day.organizationId,
				calendarId: day.calendarId,
				moves: confirmed.map(({ stop, startsAt }) => ({
					appointmentId: stop.id,
					startsAt,
					revision: stop.revision,
				})),
			},
			{
				onSuccess: (answer) => {
					if (answer.status === "slot_taken") {
						onResult({ tone: "error", text: t("taken") });
						return;
					}
					const toCall = confirmed
						.filter(({ stop }) => answer.toCall.includes(stop.id))
						.map(({ stop }) => stopName(stop));
					onResult({
						tone: "success",
						text: [
							t("moved", { count: confirmed.length }),
							...(toCall.length > 0 ? [t("toCall", { patients: toCall.join(", ") })] : []),
						].join(" "),
					});
					void onMoved();
				},
				onError: (error) =>
					onResult({
						tone: "error",
						text: errorCode(error) === "TRANSITION_REFUSED" ? t("changed") : tPage("failed"),
					}),
			},
		);
	};

	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-4" validationBehavior="aria">
			<p className="text-body text-ink">
				{t("gain", {
					before: duration(proposal.currentMin),
					after: duration(proposal.proposedMin),
				})}
			</p>
			<fieldset
				aria-labelledby={legend}
				aria-describedby={isRefused ? `${legend}-error` : `${legend}-hint`}
				className="flex flex-col gap-1"
			>
				<legend id={legend} className="pb-1 font-semibold text-body text-ink">
					{t("moves")}
				</legend>
				<p id={`${legend}-hint`} className="text-meta text-ink-muted">
					{t("tick")}
				</p>
				{rows.map(({ stop, startsAt }) => (
					<Checkbox
						key={stop.id}
						isSelected={ticked.has(stop.id)}
						onChange={(selected) => {
							setRefused(false);
							setTicked((current) => {
								const next = new Set(current);
								if (selected) next.add(stop.id);
								else next.delete(stop.id);
								return next;
							});
						}}
					>
						{t("move", {
							patient: stopName(stop),
							from: format.time(stop.startsAt),
							to: format.time(startsAt),
						})}
					</Checkbox>
				))}
			</fieldset>
			{isRefused ? (
				<div id={`${legend}-error`}>
					<Notice tone="error">{t("nothingTicked")}</Notice>
				</div>
			) : null}
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("told")}</p>
			<div>
				<Button type="submit" intent="stamp" isPending={move.isPending}>
					{t("confirm")}
				</Button>
			</div>
		</Form>
	);
}
