"use client";

import { Button, buttonClass, Dialog, DialogTrigger, Notice } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FindLocums, SentProposals } from "./find-locums";
import { MissionBadge, type Result, useLocumError } from "./locum-shared";
import { MissionApplications } from "./mission-applications";
import { MissionFacts } from "./mission-facts";
import { MissionForm } from "./mission-form";

type Outputs = inferRouterOutputs<AppRouter>["locum"]["missions"];

/** A mission as its practice runs it: its state and the next step, its facts, its applications. */
export function PracticeMission({
	organizationId,
	initial,
	form,
	replacedName,
	labels,
	canEngage,
	notPublished,
	children,
}: {
	organizationId: string;
	initial: Outputs["get"];
	/** Null when the practice's page allows no replacement any more: nothing to edit or publish. */
	form: Outputs["form"] | null;
	replacedName: string | null;
	labels: LocumLabels;
	/** An assistant prepares missions; the owner and the practitioners commit the practice. */
	canEngage: boolean;
	/** The draft was just saved by a publication that was refused. */
	notPublished: boolean;
	/** "Before you start", rendered on the server. */
	children: ReactNode;
}) {
	const t = useTranslations("Locum.mission");
	const tCommon = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { data: mission } = useQuery({
		...trpc.locum.missions.get.queryOptions({ organizationId, missionId: initial.id }),
		initialData: initial,
	});
	const open = useMutation(trpc.locum.missions.open.mutationOptions());
	const cancel = useMutation(trpc.locum.missions.cancel.mutationOptions());
	const [editing, setEditing] = useState(false);
	const [result, setResult] = useState<Result>(
		notPublished && initial.status === "draft"
			? { tone: "error", text: t("savedNotPublished") }
			: null,
	);
	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
	const failed = (error: unknown) => {
		setResult({ tone: "error", text: errorText(error) });
		void refresh();
	};

	if (editing && form) {
		return (
			<MissionForm
				organizationId={organizationId}
				form={form}
				labels={labels}
				initial={mission}
				editing={{ missionId: mission.id, revision: mission.revision }}
				onSaved={() => {
					setEditing(false);
					setResult({ tone: "success", text: t("saved") });
				}}
				onClose={() => setEditing(false)}
			/>
		);
	}

	const target = { organizationId, missionId: mission.id, revision: mission.revision };
	const toOpen = (event: "publish" | "reopen") =>
		open.mutate(
			{ ...target, event },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("published") });
					void refresh();
				},
				onError: failed,
			},
		);
	const live = mission.engagement && !mission.engagement.cancelled ? mission.engagement : null;
	const waiting = mission.status === "filled" && !live;
	const editable = form !== null && (mission.status === "draft" || mission.status === "open");
	const endable = mission.status === "draft" || mission.status === "open" || waiting;

	return (
		<div className="flex flex-col gap-12">
			<section aria-label={t("stateLabel")} className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<MissionBadge status={mission.status} waiting={waiting} />
					<p className="text-body text-ink">
						{waiting ? t("state.toReopen") : t(`state.${mission.status}`)}
					</p>
				</div>
				{form ? null : <Notice>{t("pageNotEligible")}</Notice>}
				{mission.engagement ? (
					<p className="text-body text-ink">
						<Link
							href={{
								pathname: "/pro/remplacements/engagements/[id]",
								params: { id: mission.engagement.id },
							}}
							className="link"
						>
							{t(mission.engagement.cancelled ? "cancelledWith" : "filledBy", {
								name: mission.engagement.locumName,
							})}
						</Link>
					</p>
				) : null}
				<div className="flex flex-wrap gap-3">
					{form && mission.status === "draft" ? (
						<Button
							intent="stamp"
							isPending={open.isPending}
							pendingLabel={t("publishing")}
							onPress={() => toOpen("publish")}
						>
							{t("publish")}
						</Button>
					) : null}
					{form && waiting ? (
						<Button
							intent="stamp"
							isPending={open.isPending}
							pendingLabel={t("publishing")}
							onPress={() => toOpen("reopen")}
						>
							{t("reopen")}
						</Button>
					) : null}
					{editable ? (
						<Button
							intent="ink"
							onPress={() => {
								setResult(null);
								setEditing(true);
							}}
						>
							{t("edit")}
						</Button>
					) : null}
					{form ? (
						<Link
							href={{
								pathname: "/pro/remplacements/missions/nouvelle",
								query: { from: mission.id },
							}}
							className={buttonClass("ink")}
						>
							{t("duplicate")}
						</Link>
					) : null}
					{endable ? (
						<DialogTrigger>
							<Button intent="ink" isPending={cancel.isPending} pendingLabel={t("cancelling")}>
								{t("cancel")}
							</Button>
							<Dialog
								role="alertdialog"
								title={t("cancelDialog.title")}
								closeLabel={tCommon("close")}
							>
								{({ close }) => (
									<div className="flex flex-col gap-4">
										<p className="text-body text-ink">{t("cancelDialog.body")}</p>
										<div className="flex flex-wrap gap-3">
											<Button
												intent="ink"
												onPress={() => {
													close();
													cancel.mutate(target, {
														onSuccess: () => {
															setResult({ tone: "success", text: t("cancelled") });
															void refresh();
														},
														onError: failed,
													});
												}}
											>
												{t("cancelDialog.confirm")}
											</Button>
											<Button intent="ink" onPress={close}>
												{tCommon("keep")}
											</Button>
										</div>
									</div>
								)}
							</Dialog>
						</DialogTrigger>
					) : null}
				</div>
				<ActionStatus result={result} />
			</section>

			{mission.status === "draft" ? null : (
				<MissionApplications
					organizationId={organizationId}
					mission={mission}
					labels={labels}
					canEngage={canEngage}
				/>
			)}
			{mission.status === "draft" ? null : (
				<SentProposals organizationId={organizationId} missionId={mission.id} labels={labels} />
			)}
			{form && mission.status === "open" ? (
				<FindLocums
					organizationId={organizationId}
					mission={mission}
					labels={labels}
					canEngage={canEngage}
				/>
			) : null}

			<MissionFacts terms={mission} labels={labels} replacedName={replacedName} />
			{children}
		</div>
	);
}
