"use client";

import { Button, Checkbox, Dialog, Form, Radio, RadioGroup, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";

type Agenda = inferRouterOutputs<AppRouter>["structureAgendas"]["ofPractice"][number];
type Result = { tone: "success" | "error"; text: string } | null;

/** The refusals that name their reason (`StructureAgendas.practitioner.errors`). */
const ERRORS = [
	"NOT_FOUND",
	"NOT_CLAIMED",
	"ALREADY_INVITED",
	"ALREADY_LINKED",
	"DECLINED",
	"TOO_MANY",
	"NO_PLACE",
] as const;

/**
 * The structures that run an agenda of the practitioner, or would: they answer, ask one, or leave.
 * Accepting says what changes first, and what becomes of the appointments they already have there.
 */
export function PractitionerAgendas({
	organizationId,
	agendas,
}: {
	organizationId: string;
	agendas: Agenda[];
}) {
	const t = useTranslations("StructureAgendas.practitioner");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const ask = useMutation(trpc.structureAgendas.ask.mutationOptions());
	const answer = useMutation(trpc.structureAgendas.answer.mutationOptions());
	const leave = useMutation(trpc.structureAgendas.leave.mutationOptions());
	const [finess, setFiness] = useState("");
	const [moveMine, setMoveMine] = useState(false);
	const [invalid, setInvalid] = useState<string | null>(null);
	const [sent, setSent] = useState<Result>(null);
	const [result, setResult] = useState<Result>(null);
	const [deciding, setDeciding] = useState<{ agenda: Agenda; what: "accept" | "leave" } | null>(
		null,
	);
	const [outcome, setOutcome] = useState<"keep" | "handOver">("keep");

	const failure = (error: { message: string }) => {
		const code = ERRORS.find((item) => item === error.message);
		setDeciding(null);
		setResult({ tone: "error", text: code ? t(`errors.${code}`) : tCommon("failed") });
	};
	const done = (text: string) => {
		setDeciding(null);
		setResult({ tone: "success", text });
		router.refresh();
	};

	const onAsk = (event: FormEvent) => {
		event.preventDefault();
		setSent(null);
		setInvalid(null);
		ask.mutate(
			{ organizationId, finess: finess.trim(), handOver: moveMine },
			{
				onSuccess: () => {
					setFiness("");
					setMoveMine(false);
					setSent({ tone: "success", text: t("asked") });
					router.refresh();
				},
				onError: (error) => {
					if (error.data?.code === "TOO_MANY_REQUESTS") {
						setSent({ tone: "error", text: t("rateLimited") });
						return;
					}
					// A number that designates no establishment is refused by the input's own check.
					const code = ERRORS.find((item) => item === error.message);
					if (code) setInvalid(t(`errors.${code}`));
					else if (error.data?.code === "BAD_REQUEST") setInvalid(t("errors.NOT_FOUND"));
					else setSent({ tone: "error", text: tCommon("failed") });
				},
			},
		);
	};

	const reply = (agenda: Agenda, accept: boolean) => {
		setResult(null);
		answer.mutate(
			{
				organizationId,
				agendaId: agenda.id,
				accept,
				handOver: accept && outcome === "handOver",
				locale,
			},
			{
				onSuccess: () => done(t(accept ? "done.accepted" : "done.declined", { name: agenda.name })),
				onError: failure,
			},
		);
	};
	const quit = (agenda: Agenda) => {
		setResult(null);
		leave.mutate(
			{ organizationId, agendaId: agenda.id },
			{
				onSuccess: ({ remaining }) => {
					const { name } = agenda;
					done(
						agenda.status === "requested"
							? t("done.withdrawn", { name })
							: remaining > 0
								? t("done.leaving", { name, count: remaining })
								: t("done.left", { name }),
					);
				},
				onError: failure,
			},
		);
	};

	const state = (agenda: Agenda) => {
		const date = format.dateTime(agenda.endedAt ?? agenda.requestedAt, { dateStyle: "long" });
		switch (agenda.status) {
			case "requested":
				return t(agenda.requestedBy === "practitioner" ? "status.asked" : "status.asking", {
					date,
				});
			case "declined":
				return t(agenda.requestedBy === "practitioner" ? "status.refused" : "status.declined");
			case "ending":
				return t("status.ending", { date, count: agenda.upcoming });
			default:
				return t(agenda.calendarStatus === "open" ? "status.open" : "status.closed");
		}
	};
	const decided = deciding?.agenda;

	return (
		<div className="flex max-w-3xl flex-col gap-8">
			{agendas.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{agendas.map((agenda) => (
						<li
							key={agenda.id}
							className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
						>
							<div className="flex flex-col">
								<Link
									href={{ pathname: "/etablissement/[slug]", params: { slug: agenda.slug } }}
									className="link inline-flex min-h-11 items-center text-body"
								>
									{agenda.name}
								</Link>
								<span className="text-meta text-ink-muted">{state(agenda)}</span>
							</div>
							<div className="flex flex-wrap gap-3">
								{agenda.status === "requested" && agenda.requestedBy === "structure" ? (
									<>
										<Button
											intent="ink"
											aria-label={t("acceptLabel", { name: agenda.name })}
											onPress={() => {
												setOutcome("keep");
												setDeciding({ agenda, what: "accept" });
											}}
										>
											{t("accept")}
										</Button>
										<Button
											intent="quiet"
											aria-label={t("declineLabel", { name: agenda.name })}
											isPending={
												answer.isPending &&
												answer.variables?.agendaId === agenda.id &&
												!answer.variables.accept
											}
											onPress={() => reply(agenda, false)}
										>
											{t("decline")}
										</Button>
									</>
								) : null}
								{agenda.status === "requested" && agenda.requestedBy === "practitioner" ? (
									<Button
										intent="ink"
										aria-label={t("withdrawLabel", { name: agenda.name })}
										isPending={leave.isPending && leave.variables?.agendaId === agenda.id}
										onPress={() => quit(agenda)}
									>
										{t("withdraw")}
									</Button>
								) : null}
								{agenda.status === "accepted" ? (
									<Button
										intent="ink"
										aria-label={t("leaveLabel", { name: agenda.name })}
										onPress={() => setDeciding({ agenda, what: "leave" })}
									>
										{t("leave")}
									</Button>
								) : null}
							</div>
						</li>
					))}
				</ul>
			)}
			<ActionStatus result={result} className="min-h-0" />
			<Form onSubmit={onAsk} className="flex flex-col gap-4" validationBehavior="aria">
				<h3 className="type-subtitle text-ink">{t("askHeading")}</h3>
				<TextField
					label={t("finess")}
					description={t("finessHint")}
					value={finess}
					onChange={(value) => {
						setFiness(value);
						setInvalid(null);
					}}
					isRequired
					maxLength={300}
					autoComplete="off"
					isInvalid={invalid !== null}
					errorMessage={invalid ?? undefined}
				/>
				<Checkbox isSelected={moveMine} onChange={setMoveMine}>
					{t("moveMine")}
				</Checkbox>
				<div>
					<Button intent="ink" type="submit" isPending={ask.isPending}>
						{t("ask")}
					</Button>
				</div>
				<ActionStatus result={sent} className="min-h-0" />
			</Form>
			{deciding && decided ? (
				<Dialog
					role="alertdialog"
					title={t(deciding.what === "accept" ? "acceptTitle" : "leaveTitle", {
						name: decided.name,
					})}
					closeLabel={tCommon("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setDeciding(null);
					}}
				>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">
								{deciding.what === "accept"
									? t("acceptBody")
									: t("leaveBody", { count: decided.upcoming })}
							</p>
							{deciding.what === "accept" && decided.ownUpcoming > 0 ? (
								<RadioGroup
									label={t("outcome.label", { count: decided.ownUpcoming })}
									value={outcome}
									onChange={(value) => setOutcome(value as "keep" | "handOver")}
								>
									<Radio value="keep">{t("outcome.keep")}</Radio>
									<Radio value="handOver">{t("outcome.handOver")}</Radio>
								</RadioGroup>
							) : null}
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									isPending={answer.isPending || leave.isPending}
									onPress={() =>
										deciding.what === "accept" ? reply(decided, true) : quit(decided)
									}
								>
									{t(deciding.what === "accept" ? "accept" : "leave")}
								</Button>
								<Button intent="quiet" onPress={close}>
									{t("cancel")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			) : null}
		</div>
	);
}
