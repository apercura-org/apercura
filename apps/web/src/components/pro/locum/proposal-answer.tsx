"use client";

import { Button, Dialog, DialogTrigger } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { ProposalState, type Result, useLocumError, useLocumText } from "./locum-shared";

type Mission = inferRouterOutputs<AppRouter>["locum"]["search"]["get"];

/** A practice asked the person directly: the practice has agreed, their answer settles it. */
export function ProposalAnswer({
	mission,
	proposal,
	labels,
}: {
	mission: Mission;
	proposal: NonNullable<Mission["proposal"]>;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.answer");
	const text = useLocumText(labels);
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const accept = useMutation(trpc.locum.proposals.accept.mutationOptions());
	const decline = useMutation(trpc.locum.proposals.decline.mutationOptions());
	const [result, setResult] = useState<Result>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
	const failed = (error: unknown) => {
		setResult({ tone: "error", text: errorText(error) });
		void refresh();
	};

	const onAccept = () =>
		accept.mutate(
			{ proposalId: proposal.id, revision: mission.revision },
			{
				onSuccess: (answer) => {
					void refresh();
					if (answer.status === "confirmed") {
						router.push({
							pathname: "/pro/remplacements/engagements/[id]",
							params: { id: answer.engagementId },
						});
						return;
					}
					setResult({
						tone: "error",
						text: t("unavailable", { dates: answer.dates.map(text.shortDay).join(", ") }),
					});
				},
				onError: failed,
			},
		);

	const onDecline = () =>
		decline.mutate(
			{ proposalId: proposal.id },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("declined") });
					void refresh();
				},
				onError: failed,
			},
		);

	return (
		<section aria-labelledby="locum-answer" className="flex max-w-3xl flex-col gap-4">
			<h2 id="locum-answer" className="type-title text-ink">
				{t("heading")}
			</h2>
			{proposal.status === "pending" ? (
				<>
					<div className="flex max-w-[65ch] flex-col gap-2 text-body text-ink">
						<p>{t("body")}</p>
						<p>{t("others")}</p>
						<p className="font-semibold">
							{t("until", { date: text.moment(proposal.expiresAt, proposal.timeZone) })}
						</p>
					</div>
					<div className="flex flex-wrap gap-3">
						<Answer
							intent="stamp"
							dialog="acceptDialog"
							label={t("accept")}
							isPending={accept.isPending}
							onConfirm={onAccept}
						/>
						<Answer
							intent="ink"
							dialog="declineDialog"
							label={t("decline")}
							isPending={decline.isPending}
							onConfirm={onDecline}
						/>
					</div>
				</>
			) : proposal.status === "closed" ? (
				<ProposalState status={proposal.status} reason={proposal.reason} />
			) : (
				<p className="text-body text-ink">{t(`state.${proposal.status}`)}</p>
			)}
			<ActionStatus result={result} />
		</section>
	);
}

/** One answer, confirmed in a dialog that says what it commits to. */
function Answer({
	intent,
	dialog,
	label,
	isPending,
	onConfirm,
}: {
	intent: "stamp" | "ink";
	dialog: "acceptDialog" | "declineDialog";
	label: string;
	isPending: boolean;
	onConfirm: () => void;
}) {
	const t = useTranslations("Locum.answer");
	const tAgenda = useTranslations("Agenda.common");
	return (
		<DialogTrigger>
			<Button intent={intent} isPending={isPending}>
				{label}
			</Button>
			<Dialog role="alertdialog" title={t(`${dialog}.title`)} closeLabel={tAgenda("close")}>
				{({ close }) => (
					<div className="flex flex-col gap-4">
						<p className="text-body text-ink">{t(`${dialog}.body`)}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent={intent}
								onPress={() => {
									close();
									onConfirm();
								}}
							>
								{t(`${dialog}.confirm`)}
							</Button>
							<Button intent="ink" onPress={close}>
								{tAgenda("close")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</DialogTrigger>
	);
}
