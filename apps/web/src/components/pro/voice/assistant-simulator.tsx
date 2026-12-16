"use client";

import { Button, Form, Notice, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { errorCode, sectionHeading } from "../agenda/agenda-shared";

interface Line {
	who: "caller" | "assistant";
	text: string;
}

interface Trial {
	callId: string;
	/** The last turn answered. */
	turn: number;
	lines: Line[];
	/** What a real call would do now. */
	directive: "listen" | "transfer" | "hang_up";
}

const ERRORS = ["NOT_CONFIGURED", "TOO_MANY_REQUESTS", "CALL_ENDED", "NOT_FOUND"] as const;

/**
 * A call in writing, on the engine real calls run on. The server books nothing in it, keeps no
 * message, and erases it at the end.
 */
export function AssistantSimulator({ organizationId }: { organizationId: string }) {
	const t = useTranslations("VoiceAssistant.page.trial");
	const tPage = useTranslations("VoiceAssistant.page");
	const trpc = useTRPC();
	const [trial, setTrial] = useState<Trial | null>(null);
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const field = useRef<HTMLInputElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const start = useMutation(trpc.voice.simulation.start.mutationOptions());
	const say = useMutation(trpc.voice.simulation.say.mutationOptions());
	const end = useMutation(trpc.voice.simulation.end.mutationOptions());
	const callId = trial?.callId;
	const over = trial !== null && trial.directive !== "listen";

	useEffect(() => {
		if (callId) field.current?.focus();
	}, [callId]);

	const failed = (cause: unknown) => {
		const code = errorCode(cause);
		const known = ERRORS.find((candidate) => candidate === code);
		setError(t(known ? `errors.${known}` : "errors.other"));
	};

	const begin = () => {
		setError(null);
		// A try left open is erased an hour later anyway: nothing to wait for.
		if (trial) end.mutate({ organizationId, callId: trial.callId });
		start.mutate(
			{ organizationId },
			{
				onSuccess: (reply) => {
					setText("");
					setTrial({
						callId: reply.callId,
						turn: reply.turn,
						directive: reply.directive,
						lines: [{ who: "assistant", text: reply.say }],
					});
				},
				onError: failed,
			},
		);
	};

	const send = () => {
		const said = text.trim();
		if (!trial || over || !said || say.isPending) return;
		setError(null);
		say.mutate(
			{ organizationId, callId: trial.callId, turn: trial.turn + 1, text: said },
			{
				onSuccess: (reply) => {
					setText("");
					setTrial({
						callId: reply.callId,
						turn: reply.turn,
						directive: reply.directive,
						lines: [
							...trial.lines,
							{ who: "caller", text: said },
							{ who: "assistant", text: reply.say },
						],
					});
					field.current?.focus();
				},
				onError: failed,
			},
		);
	};

	const stop = () => {
		if (trial) end.mutate({ organizationId, callId: trial.callId });
		setTrial(null);
		setText("");
		setError(null);
		// The button that had the focus goes with the trial.
		heading.current?.focus();
	};

	return (
		<section aria-labelledby="assistant-trial" className="flex max-w-3xl flex-col gap-5">
			<h2 id="assistant-trial" ref={heading} tabIndex={-1} className={sectionHeading}>
				{t("heading")}
			</h2>
			<Notice tone="info">{t("notice")}</Notice>
			{trial ? (
				<>
					<div
						role="log"
						aria-label={t("log")}
						className="flex flex-col gap-3 border-y border-rule-soft py-5"
					>
						{trial.lines.map((line, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: lines are only ever added at the end.
							<p key={index} className="max-w-[65ch] break-words text-body text-ink">
								<span className="font-semibold">{tPage(`speaker.${line.who}`)}</span> {line.text}
							</p>
						))}
						{over ? (
							<p className="text-body text-ink-muted">
								{t(trial.directive === "transfer" ? "wouldTransfer" : "wouldHangUp")}
							</p>
						) : null}
					</div>
					{over ? null : (
						<Form
							validationBehavior="aria"
							className="flex flex-col gap-4"
							onSubmit={(event) => {
								event.preventDefault();
								send();
							}}
						>
							<TextField
								ref={field}
								label={t("field")}
								description={t("fieldHint")}
								autoComplete="off"
								maxLength={1_000}
								value={text}
								onChange={setText}
							/>
							<div>
								<Button
									type="submit"
									intent="stamp"
									isPending={say.isPending}
									pendingLabel={tPage("pending")}
								>
									{t("send")}
								</Button>
							</div>
						</Form>
					)}
					<div className="flex flex-wrap gap-3">
						<Button
							intent="ink"
							isPending={start.isPending}
							pendingLabel={tPage("pending")}
							onPress={begin}
						>
							{t("restart")}
						</Button>
						<Button intent="quiet" isDisabled={say.isPending} onPress={stop}>
							{t("stop")}
						</Button>
					</div>
				</>
			) : (
				<div>
					<Button
						intent="stamp"
						isPending={start.isPending}
						pendingLabel={tPage("pending")}
						onPress={begin}
					>
						{t("start")}
					</Button>
				</div>
			)}
			<div aria-live="polite">
				{error ? (
					<Notice tone="error" role="none">
						{error}
					</Notice>
				) : null}
			</div>
		</section>
	);
}
