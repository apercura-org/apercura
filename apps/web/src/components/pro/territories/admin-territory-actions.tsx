"use client";

import { TERRITORY_LIMITS, type TerritoryStatus } from "@apercura/core/territories";
import { Button, Form, Radio, RadioGroup, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { useRouter } from "~/i18n/navigation";
import { territoryReasonSchema } from "~/lib/territory-schema";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { useFieldErrors, useTerritoryError } from "./use-territory-error";

type Result = { tone: "success" | "error"; text: string } | null;

/** The outcome of an action on a territory, said once the page shows what it changed. */
function useOutcome() {
	const router = useRouter();
	const refusal = useTerritoryError();
	const [result, setResult] = useState<Result>(null);
	return {
		result,
		done: (text: string) => {
			setResult({ tone: "success", text });
			router.refresh();
		},
		failed: (error: unknown) => setResult({ tone: "error", text: refusal(error) }),
	};
}

/** Puts the page online, or takes it down. */
export function TerritoryPublication({
	territoryId,
	status,
}: {
	territoryId: string;
	status: TerritoryStatus;
}) {
	const t = useTranslations("Territories.admin");
	const trpc = useTRPC();
	const { result, done, failed } = useOutcome();
	const online = status === "published";
	const change = useMutation(
		trpc.territories.setOnline.mutationOptions({
			onSuccess: (_, input) => done(t(input.online ? "published" : "suspended")),
			onError: failed,
		}),
	);
	return (
		<div className="flex flex-col gap-4">
			<div>
				<Button
					intent={online ? "ink" : "stamp"}
					isPending={change.isPending}
					pendingLabel={t("pending")}
					onPress={() => change.mutate({ territoryId, online: !online })}
				>
					{online ? t("suspend") : t("publish")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</div>
	);
}

/** Who writes the page: accounts that exist, added by the address they verified. */
export function TerritoryEditors({
	territoryId,
	editors,
}: {
	territoryId: string;
	editors: readonly { userId: string; name: string; email: string }[];
}) {
	const t = useTranslations("Territories.admin");
	const tField = useTranslations("Territories.errors.field");
	const trpc = useTRPC();
	const { result, done, failed } = useOutcome();
	const { form, focusInvalid } = useFocusInvalid();
	const [email, setEmail] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const add = useMutation(
		trpc.territories.addEditor.mutationOptions({
			onSuccess: () => {
				setEmail("");
				setSubmitted(false);
				done(t("editorAdded"));
			},
			onError: failed,
		}),
	);
	const remove = useMutation(
		trpc.territories.removeEditor.mutationOptions({
			onSuccess: () => done(t("editorRemoved")),
			onError: failed,
		}),
	);
	const valid = z.email().safeParse(email.trim()).success;
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (valid) add.mutate({ territoryId, email: email.trim() });
		else focusInvalid();
	};
	return (
		<div ref={form} className="flex max-w-2xl flex-col gap-5">
			{editors.length === 0 ? (
				<p className="text-body text-ink">{t("noEditor")}</p>
			) : (
				<ul className="flex flex-col">
					{editors.map(({ userId, name, email: address }) => (
						<li
							key={userId}
							className="flex flex-wrap items-center justify-between gap-3 border-rule-soft border-b py-2"
						>
							<span className="min-w-0 text-body text-ink">
								<span className="block">{name}</span>
								<span className="block break-all text-meta text-ink-muted">{address}</span>
							</span>
							<Button
								intent="quiet"
								aria-label={t("removeEditorOf", { email: address })}
								isDisabled={remove.isPending}
								onPress={() => remove.mutate({ territoryId, userId })}
							>
								{t("removeEditor")}
							</Button>
						</li>
					))}
				</ul>
			)}
			<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
				<TextField
					label={t("editorEmail")}
					type="email"
					description={t("editorHint")}
					value={email}
					onChange={setEmail}
					isRequired
					isInvalid={submitted && !valid}
					errorMessage={tField("email")}
				/>
				<div>
					<Button type="submit" intent="ink" isPending={add.isPending} pendingLabel={t("pending")}>
						{t("addEditor")}
					</Button>
				</div>
				<ActionStatus result={result} />
			</Form>
		</div>
	);
}

/** Puts the text that waits online, or sends it back with a reason its editors read. */
export function TerritoryReview({
	territoryId,
	revision,
	waiting,
}: {
	territoryId: string;
	/** The text on the screen: one changed meanwhile is not approved by mistake. */
	revision: number;
	/** Whether a text waits. The outcome of the last decision is still said once none does. */
	waiting: boolean;
}) {
	const t = useTranslations("Territories.admin");
	const trpc = useTRPC();
	const { result, done, failed } = useOutcome();
	const fieldErrors = useFieldErrors();
	const { form, focusInvalid } = useFocusInvalid();
	const [decision, setDecision] = useState("approve");
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const approve = useMutation(
		trpc.territories.approve.mutationOptions({
			onSuccess: () => done(t("approved")),
			onError: failed,
		}),
	);
	const refuse = useMutation(
		trpc.territories.refuse.mutationOptions({
			onSuccess: () => {
				setReason("");
				setSubmitted(false);
				done(t("refused"));
			},
			onError: failed,
		}),
	);
	const parsed = z.object({ reason: territoryReasonSchema }).safeParse({ reason });
	const error = submitted && !parsed.success ? fieldErrors(parsed.error).reason : undefined;
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		if (decision === "approve") {
			approve.mutate({ territoryId, revision });
			return;
		}
		setSubmitted(true);
		if (parsed.success) refuse.mutate({ territoryId, revision, reason: parsed.data.reason });
		else focusInvalid();
	};
	return (
		<div ref={form} className="flex flex-col gap-5">
			{waiting ? (
				<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-2xl gap-5">
					<RadioGroup label={t("decision")} value={decision} onChange={setDecision}>
						<Radio value="approve">{t("approve")}</Radio>
						<Radio value="refuse">{t("refuse")}</Radio>
					</RadioGroup>
					{decision === "refuse" ? (
						<TextAreaField
							label={t("reason")}
							description={t("reasonHint", { max: TERRITORY_LIMITS.reason })}
							value={reason}
							onChange={setReason}
							rows={3}
							isRequired
							isInvalid={error !== undefined}
							errorMessage={error}
						/>
					) : null}
					<div>
						<Button
							type="submit"
							intent={decision === "approve" ? "stamp" : "ink"}
							isPending={approve.isPending || refuse.isPending}
							pendingLabel={t("pending")}
						>
							{decision === "approve" ? t("approveAction") : t("refuseAction")}
						</Button>
					</div>
				</Form>
			) : null}
			<ActionStatus result={result} />
		</div>
	);
}
