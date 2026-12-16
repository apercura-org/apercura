"use client";

import { Button, Dialog, DialogTrigger, Form, TextAreaField } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
import type { LocumLabels } from "~/lib/locum-labels";
import { answerMessageSchema, OPENING_FIELDS } from "~/lib/openings-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { WriteFromAnswer } from "../messages/write-from-answer";
import { OpeningFacts } from "./opening-facts";
import { AnswerBadge, useOpeningError } from "./openings-shared";

type Opening = inferRouterOutputs<AppRouter>["openings"]["get"];

/** An opening as another practitioner reads it: the facts, then their answer. */
export function ReaderOpening({
	initial,
	labels,
	messaging,
	children,
}: {
	initial: Opening;
	labels: LocumLabels;
	/** Messages between professionals are on: an accepted contact may be written to here. */
	messaging: boolean;
	/** What the texts ask of the contract, rendered on the server. */
	children: ReactNode;
}) {
	const t = useTranslations("Openings.answer");
	const trpc = useTRPC();
	const { data: opening } = useQuery({
		...trpc.openings.get.queryOptions({ openingId: initial.id }),
		initialData: initial,
	});
	return (
		<div className="flex flex-col gap-12">
			<OpeningFacts
				terms={opening}
				labels={labels}
				practitioner={opening.practitioner}
				town={opening.town}
				withheld={opening.site === null && opening.practitioner === null}
			/>
			{children}
			<section aria-labelledby="opening-answer" className="flex max-w-3xl flex-col gap-4">
				<h2 id="opening-answer" className="type-title text-ink">
					{t("heading")}
				</h2>
				<MyAnswer opening={opening} messaging={messaging} />
			</section>
		</div>
	);
}

/** Where the person stands on this opening, and what they can do about it. */
function MyAnswer({ opening, messaging }: { opening: Opening; messaging: boolean }) {
	const t = useTranslations("Openings.answer");
	const tAgenda = useTranslations("Agenda.common");
	const errorText = useOpeningError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { form, focusInvalid } = useFocusInvalid();
	const send = useMutation(trpc.openings.answers.send.mutationOptions());
	const withdraw = useMutation(trpc.openings.answers.withdraw.mutationOptions());
	const [message, setMessage] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	const outcome = (text: string) => ({
		onSuccess: () => setResult({ tone: "success", text }),
		onError: (error: unknown) => setResult({ tone: "error", text: errorText(error) }),
		// What is printed may be out of date: the refusal says so, the page follows.
		onSettled: () => void queryClient.invalidateQueries({ queryKey: trpc.openings.pathKey() }),
	});

	const { answer } = opening;
	const parsed = answerMessageSchema.safeParse(message);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		send.mutate({ openingId: opening.id, message: parsed.data }, outcome(t("sent")));
	};

	return (
		<>
			{answer ? (
				<div className="flex flex-col gap-4">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<AnswerBadge status={answer.status} />
						<p className="text-body text-ink">{t(`state.${answer.status}`)}</p>
					</div>
					{answer.email ? (
						<p className="text-body text-ink">
							{t("email")}{" "}
							<a href={`mailto:${answer.email}`} className="link break-all">
								{answer.email}
							</a>
						</p>
					) : null}
					{messaging && answer.email ? (
						<WriteFromAnswer
							openingId={opening.id}
							answerId={answer.id}
							name={opening.practitioner?.name ?? null}
						/>
					) : null}
					{answer.message ? (
						<p className="whitespace-pre-line break-words text-body text-ink-muted">
							{answer.message}
						</p>
					) : null}
					{answer.status === "withdrawn" ? null : (
						<div>
							<DialogTrigger>
								<Button intent="ink" isPending={withdraw.isPending} pendingLabel={t("withdrawing")}>
									{t("withdraw")}
								</Button>
								<Dialog
									role="alertdialog"
									title={t("withdrawDialog.title")}
									closeLabel={tAgenda("close")}
								>
									{({ close }) => (
										<div className="flex flex-col gap-4">
											<p className="text-body text-ink">{t("withdrawDialog.body")}</p>
											<div className="flex flex-wrap gap-3">
												<Button
													intent="ink"
													onPress={() => {
														close();
														withdraw.mutate({ answerId: answer.id }, outcome(t("withdrawn")));
													}}
												>
													{t("withdrawDialog.confirm")}
												</Button>
												<Button intent="ink" onPress={close}>
													{tAgenda("keep")}
												</Button>
											</div>
										</div>
									)}
								</Dialog>
							</DialogTrigger>
						</div>
					)}
				</div>
			) : opening.refusal ? (
				<p className="text-body text-ink">{t(`refusal.${opening.refusal}`)}</p>
			) : !opening.open ? (
				<p className="text-body text-ink">{t("closed")}</p>
			) : (
				<div ref={form}>
					<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
						<TextAreaField
							label={t("message")}
							description={t("messageHint")}
							value={message}
							onChange={setMessage}
							maxLength={OPENING_FIELDS.message}
							rows={6}
							isRequired
							isInvalid={submitted && !parsed.success}
							errorMessage={t("messageInvalid")}
						/>
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("shared")}</p>
						<div>
							<Button
								intent="stamp"
								type="submit"
								isPending={send.isPending}
								pendingLabel={t("sending")}
							>
								{t("submit")}
							</Button>
						</div>
					</Form>
				</div>
			)}
			<ActionStatus result={result} />
		</>
	);
}
