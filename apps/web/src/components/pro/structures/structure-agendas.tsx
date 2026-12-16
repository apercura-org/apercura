"use client";

import { Button, Dialog, Form, Radio, RadioGroup, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";

export interface StructureAgenda {
	id: string;
	status: string;
	requestedBy: string;
	requestedAt: Date;
	endedAt: Date | null;
	calendarId: string | null;
	calendarStatus: string | null;
	/** Appointments and requests still to come. */
	upcoming: number;
	name: string;
	occupation: string | null;
	slug: string;
}
type Result = { tone: "success" | "error"; text: string } | null;

/** The refusals of a request that name their reason (`StructureAgendas.host.errors`). */
const ERRORS = [
	"NOT_FOUND",
	"NOT_CLAIMED",
	"ALREADY_INVITED",
	"ALREADY_LINKED",
	"DECLINED",
	"TOO_MANY",
	"NO_PLACE",
] as const;

const heading = "type-title text-ink";

/**
 * The agendas a structure runs, for its owner: offer to run one, answer a practitioner who asked,
 * set one up, or end it, saying what becomes of the patients still expected.
 */
export function StructureAgendas({
	organizationId,
	agendas,
}: {
	organizationId: string;
	agendas: StructureAgenda[];
}) {
	const t = useTranslations("StructureAgendas.host");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const invite = useMutation(trpc.structureAgendas.invite.mutationOptions());
	const answer = useMutation(trpc.structureAgendas.answerRequest.mutationOptions());
	const end = useMutation(trpc.structureAgendas.end.mutationOptions());
	const [reference, setReference] = useState("");
	const [invalid, setInvalid] = useState<string | null>(null);
	const [sent, setSent] = useState<Result>(null);
	const [result, setResult] = useState<Result>(null);
	const [ending, setEnding] = useState<StructureAgenda | null>(null);
	const [outcome, setOutcome] = useState<"keep" | "handOver">("keep");

	const failure = (error: { message: string }) => {
		const code = ERRORS.find((item) => item === error.message);
		setResult({ tone: "error", text: code ? t(`errors.${code}`) : tCommon("failed") });
	};

	const onInvite = (event: FormEvent) => {
		event.preventDefault();
		setSent(null);
		setInvalid(null);
		invite.mutate(
			{ organizationId, ref: reference.trim() },
			{
				onSuccess: () => {
					setReference("");
					setSent({ tone: "success", text: t("invited") });
					router.refresh();
				},
				onError: (error) => {
					if (error.data?.code === "TOO_MANY_REQUESTS") {
						setSent({ tone: "error", text: t("rateLimited") });
						return;
					}
					// A reference that designates no page is refused by the input's own check.
					const code = ERRORS.find((item) => item === error.message);
					if (code) setInvalid(t(`errors.${code}`));
					else if (error.data?.code === "BAD_REQUEST") setInvalid(t("errors.NOT_FOUND"));
					else setSent({ tone: "error", text: tCommon("failed") });
				},
			},
		);
	};

	const reply = (agenda: StructureAgenda, accept: boolean) => {
		setResult(null);
		answer.mutate(
			{ organizationId, agendaId: agenda.id, accept, locale },
			{
				onSuccess: () => {
					setResult({
						tone: "success",
						text: t(accept ? "done.accepted" : "done.declined", { name: agenda.name }),
					});
					router.refresh();
				},
				onError: failure,
			},
		);
	};

	const stop = (agenda: StructureAgenda, handOver: boolean) => {
		setResult(null);
		end.mutate(
			{ organizationId, agendaId: agenda.id, handOver },
			{
				onSuccess: ({ handedOver, remaining }) => {
					const { name } = agenda;
					setResult({
						tone: "success",
						text:
							agenda.status === "requested"
								? t("done.withdrawn", { name })
								: handedOver > 0
									? t("done.handedOver", { name, count: handedOver })
									: remaining > 0
										? t("done.ending", { name, count: remaining })
										: t("done.ended", { name }),
					});
					setEnding(null);
					router.refresh();
				},
				onError: (error) => {
					setEnding(null);
					failure(error);
				},
			},
		);
	};

	const state = (agenda: StructureAgenda) => {
		const date = format.dateTime(agenda.endedAt ?? agenda.requestedAt, { dateStyle: "long" });
		switch (agenda.status) {
			case "requested":
				return t(agenda.requestedBy === "structure" ? "status.asked" : "status.asking", { date });
			case "declined":
				return t("status.declined");
			case "ending":
				return t("status.ending", { date, count: agenda.upcoming });
			default:
				return t(agenda.calendarStatus === "open" ? "status.open" : "status.closed");
		}
	};
	const answering = (agenda: StructureAgenda, accept: boolean) =>
		answer.isPending &&
		answer.variables?.agendaId === agenda.id &&
		answer.variables.accept === accept;

	return (
		<div className="flex max-w-3xl flex-col gap-12">
			<section aria-labelledby="agendas-invite" className="flex flex-col gap-4">
				<h2 id="agendas-invite" className={heading}>
					{t("inviteHeading")}
				</h2>
				<Form onSubmit={onInvite} className="flex flex-col gap-4" validationBehavior="aria">
					<TextField
						label={t("reference")}
						description={t("referenceHint")}
						value={reference}
						onChange={(value) => {
							setReference(value);
							setInvalid(null);
						}}
						isRequired
						maxLength={300}
						autoComplete="off"
						isInvalid={invalid !== null}
						errorMessage={invalid ?? undefined}
					/>
					<div>
						<Button intent="stamp" type="submit" isPending={invite.isPending}>
							{t("invite")}
						</Button>
					</div>
					<ActionStatus result={sent} className="min-h-0" />
				</Form>
			</section>
			<section aria-labelledby="agendas-list" className="flex flex-col gap-4">
				<h2 id="agendas-list" className={heading}>
					{t("listHeading")}
				</h2>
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
										href={{ pathname: "/praticien/[slug]", params: { slug: agenda.slug } }}
										className="link inline-flex min-h-11 items-center text-body"
									>
										{agenda.name}
									</Link>
									<span className="text-meta text-ink-muted">
										{[agenda.occupation, state(agenda)].filter(Boolean).join(" · ")}
									</span>
								</div>
								<div className="flex flex-wrap gap-3">
									{agenda.status === "requested" && agenda.requestedBy === "practitioner" ? (
										<>
											<Button
												intent="ink"
												aria-label={t("acceptLabel", { name: agenda.name })}
												isPending={answering(agenda, true)}
												onPress={() => reply(agenda, true)}
											>
												{t("accept")}
											</Button>
											<Button
												intent="quiet"
												aria-label={t("declineLabel", { name: agenda.name })}
												isPending={answering(agenda, false)}
												onPress={() => reply(agenda, false)}
											>
												{t("decline")}
											</Button>
										</>
									) : null}
									{agenda.status === "requested" && agenda.requestedBy === "structure" ? (
										<Button
											intent="ink"
											aria-label={t("withdrawLabel", { name: agenda.name })}
											isPending={end.isPending && end.variables?.agendaId === agenda.id}
											onPress={() => stop(agenda, false)}
										>
											{t("withdraw")}
										</Button>
									) : null}
									{agenda.status === "accepted" && agenda.calendarId ? (
										<Link
											href={{
												pathname: "/pro/structures/[id]/agendas/[agenda]",
												params: { id: organizationId, agenda: agenda.calendarId },
											}}
											className="link inline-flex min-h-11 items-center text-body"
										>
											{t("settings")}
											<span className="sr-only"> ({agenda.name})</span>
										</Link>
									) : null}
									{agenda.status === "accepted" || agenda.status === "ending" ? (
										<Button
											intent="ink"
											aria-label={t(agenda.status === "ending" ? "handOverLabel" : "endLabel", {
												name: agenda.name,
											})}
											onPress={() => {
												setOutcome(agenda.status === "ending" ? "handOver" : "keep");
												setEnding(agenda);
											}}
										>
											{t(agenda.status === "ending" ? "handOver" : "end")}
										</Button>
									) : null}
								</div>
							</li>
						))}
					</ul>
				)}
				<ActionStatus result={result} className="min-h-0" />
			</section>
			<p>
				<Link
					href={{
						pathname: "/pro/structures/[id]/agendas/journal",
						params: { id: organizationId },
					}}
					className="link inline-flex min-h-11 items-center"
				>
					{tCommon("accessLogLink")}
				</Link>
			</p>
			{ending ? (
				<Dialog
					role="alertdialog"
					title={t(ending.status === "ending" ? "handOverTitle" : "endTitle", {
						name: ending.name,
					})}
					closeLabel={tCommon("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setEnding(null);
					}}
				>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">
								{t(ending.status === "ending" ? "handOverBody" : "endBody", {
									count: ending.upcoming,
								})}
							</p>
							{ending.status === "accepted" && ending.upcoming > 0 ? (
								<RadioGroup
									label={t("outcome.label")}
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
									isPending={end.isPending}
									onPress={() => stop(ending, outcome === "handOver")}
								>
									{t(ending.status === "ending" ? "handOver" : "end")}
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
