"use client";

import {
	DEFAULT_PROPOSAL_DELAY,
	PROPOSAL_DELAYS_HOURS,
	type ProposalDelay,
} from "@apercura/core/locum";
import { Badge, Button, Checkbox, Dialog, ListBoxItem, Notice, Select } from "@apercura/ui";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { LocumLabels } from "~/lib/locum-labels";
import { PROPOSAL_RECIPIENTS } from "~/lib/locum-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FavouriteButton } from "./favourite-button";
import { LocumName, StudentLine } from "./locum-person";
import { PagedList, ProposalState, type Result, useLocumError, useLocumText } from "./locum-shared";
import { MessageButton } from "./message-button";

type Outputs = inferRouterOutputs<AppRouter>["locum"];
type Found = Outputs["proposals"]["locums"]["items"][number];

/** The locums an open mission may be proposed to, and the request sent to those chosen. */
export function FindLocums({
	organizationId,
	mission,
	labels,
	canEngage,
}: {
	organizationId: string;
	mission: Pick<Outputs["missions"]["get"], "id" | "revision" | "days">;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.find");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const query = useInfiniteQuery(
		trpc.locum.proposals.locums.infiniteQueryOptions(
			{ organizationId, missionId: mission.id },
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const send = useMutation(trpc.locum.proposals.send.mutationOptions());
	const [chosen, setChosen] = useState<readonly string[]>([]);
	const [asking, setAsking] = useState(false);
	const [result, setResult] = useState<Result>(null);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	const open = items.filter((item) => item.refusal === null);
	// Someone who left the list meanwhile is no longer chosen.
	const ready = chosen.filter((id) => open.some((item) => item.profileId === id));

	const onPropose = () => {
		if (ready.length === 0) {
			setResult({ tone: "error", text: t("nobody") });
			return;
		}
		if (ready.length > PROPOSAL_RECIPIENTS) {
			setResult({ tone: "error", text: t("tooMany", { count: PROPOSAL_RECIPIENTS }) });
			return;
		}
		setResult(null);
		setAsking(true);
	};

	const onSend = (delayHours: ProposalDelay) =>
		send.mutate(
			{
				organizationId,
				missionId: mission.id,
				revision: mission.revision,
				profileIds: ready,
				delayHours,
			},
			{
				onSuccess: ({ sent, skipped }) => {
					setChosen([]);
					setResult({
						tone: sent > 0 ? "success" : "error",
						text: [
							t("sent", { count: sent }),
							...(skipped > 0 ? [t("skipped", { count: skipped })] : []),
						].join(" "),
					});
				},
				onError: (error) => setResult({ tone: "error", text: errorText(error) }),
				onSettled: () => {
					setAsking(false);
					void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
				},
			},
		);

	return (
		<section aria-labelledby="locum-find" className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<h2 id="locum-find" className="type-title text-ink">
					{t("heading")}
				</h2>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("lead")}</p>
			</div>
			<PagedList query={query} label={t("heading")}>
				{items.length === 0 ? (
					<p className="max-w-[65ch] text-body text-ink">{t("none")}</p>
				) : (
					<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
						{items.map((item) => (
							<LocumRow
								key={item.profileId}
								organizationId={organizationId}
								item={item}
								days={mission.days.length}
								labels={labels}
								choice={
									canEngage && item.refusal === null
										? {
												isSelected: ready.includes(item.profileId),
												onChange: (selected) =>
													setChosen((ids) =>
														selected
															? [...ids, item.profileId]
															: ids.filter((id) => id !== item.profileId),
													),
											}
										: null
								}
								onDone={setResult}
							/>
						))}
					</ul>
				)}
			</PagedList>
			{open.length === 0 ? null : canEngage ? (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<Button intent="ink" onPress={onPropose}>
						{t("propose")}
					</Button>
					<p aria-live="polite" className="text-meta text-ink-muted">
						{t("chosen", { count: ready.length })}
					</p>
				</div>
			) : (
				<p className="text-meta text-ink-muted">{t("assistantNote")}</p>
			)}
			<ActionStatus result={result} />
			{asking ? (
				<ProposeDialog
					count={ready.length}
					students={open.filter((item) => item.student && ready.includes(item.profileId))}
					isPending={send.isPending}
					onClose={() => setAsking(false)}
					onSend={onSend}
				/>
			) : null}
		</section>
	);
}

function LocumRow({
	organizationId,
	item,
	days,
	labels,
	choice,
	onDone,
}: {
	organizationId: string;
	item: Found;
	/** Days of the mission. */
	days: number;
	labels: LocumLabels;
	/** Null when the mission cannot be proposed to them, or the member may not propose it. */
	choice: { isSelected: boolean; onChange: (selected: boolean) => void } | null;
	onDone: (result: Result) => void;
}) {
	const t = useTranslations("Locum.find");
	const tReceived = useTranslations("Locum.received");
	const text = useLocumText(labels);
	return (
		<li className="flex flex-col gap-2 py-4">
			<div className="flex flex-col">
				<h3 className="type-subtitle text-ink">
					<LocumName name={item.name} slug={item.slug} />
				</h3>
				<StudentLine student={item.student} />
				<p className="text-body text-ink">
					{item.fittingDays === null ? t("fitUnknown") : t("fit", { fit: item.fittingDays, days })}
				</p>
				<p className="text-meta text-ink-muted">
					{[
						text.occupation(item.listingSlug),
						item.town,
						tReceived("distance", { km: item.distanceKm }),
					].join(" · ")}
				</p>
				{item.software.length > 0 ? (
					<p className="text-meta text-ink-muted">
						{t("software", {
							names: item.software
								.map(({ name, usedByMission }) =>
									usedByMission ? tReceived("softwareUsed", { name }) : name,
								)
								.join(", "),
						})}
					</p>
				) : null}
			</div>
			<div className="flex flex-wrap items-center gap-x-6 gap-y-2">
				{choice ? (
					<Checkbox isSelected={choice.isSelected} onChange={choice.onChange}>
						{t("choose", { name: item.name })}
					</Checkbox>
				) : item.refusal ? (
					<Badge>{t(`refusal.${item.refusal}`)}</Badge>
				) : null}
				<FavouriteButton
					target={{ organizationId, profileId: item.profileId }}
					name={item.name}
					kept={item.favourite}
					onDone={onDone}
				/>
			</div>
		</li>
	);
}

/** What asking commits to, and how long the people asked have to answer. */
function ProposeDialog({
	count,
	students,
	isPending,
	onClose,
	onSend,
}: {
	count: number;
	/** The students among them: until when each may replace is read again before asking. */
	students: readonly Found[];
	isPending: boolean;
	onClose: () => void;
	onSend: (delayHours: ProposalDelay) => void;
}) {
	const t = useTranslations("Locum.find.dialog");
	const tAgenda = useTranslations("Agenda.common");
	const [delay, setDelay] = useState<ProposalDelay>(DEFAULT_PROPOSAL_DELAY);
	return (
		<Dialog
			title={t("title", { count })}
			closeLabel={tAgenda("close")}
			isOpen
			onOpenChange={(isOpen) => {
				if (!isOpen) onClose();
			}}
		>
			<div className="flex flex-col gap-4">
				<p className="text-body text-ink">{t("body")}</p>
				{students.length > 0 ? (
					<ul className="flex flex-col gap-2">
						{students.map((item) => (
							<li key={item.profileId} className="text-body text-ink">
								{item.name}
								<StudentLine student={item.student} />
							</li>
						))}
					</ul>
				) : null}
				<Select
					label={t("delay")}
					description={t("delayHint")}
					selectedKey={String(delay)}
					onSelectionChange={(key) => {
						const hours = PROPOSAL_DELAYS_HOURS.find((item) => String(item) === key);
						if (hours) setDelay(hours);
					}}
				>
					{PROPOSAL_DELAYS_HOURS.map((hours) => (
						<ListBoxItem key={hours} id={String(hours)}>
							{hours === 168 ? t("week") : t("hours", { hours })}
						</ListBoxItem>
					))}
				</Select>
				<div className="flex flex-wrap gap-3">
					<Button intent="stamp" isPending={isPending} onPress={() => onSend(delay)}>
						{t("confirm")}
					</Button>
					<Button intent="ink" onPress={onClose}>
						{tAgenda("close")}
					</Button>
				</div>
			</div>
		</Dialog>
	);
}

/** The requests already sent for a mission, with the answers; nothing when there are none. */
export function SentProposals({
	organizationId,
	missionId,
	labels,
}: {
	organizationId: string;
	missionId: string;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.find");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const query = useQuery(trpc.locum.proposals.sent.queryOptions({ organizationId, missionId }));
	if (query.isError) return <Notice tone="error">{tCommon("loadFailed")}</Notice>;
	if (!query.data || query.data.length === 0) return null;
	return (
		<section aria-labelledby="locum-sent" className="flex flex-col gap-4">
			<h2 id="locum-sent" className="type-title text-ink">
				{t("sentHeading")}
			</h2>
			<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
				{query.data.map((item) => (
					<li
						key={item.id}
						className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3"
					>
						<div className="flex flex-col">
							<LocumName name={item.name} slug={item.slug} />
							<StudentLine student={item.student} />
							{item.status === "pending" ? (
								<span className="text-meta text-ink-muted">
									{tCommon("answerBefore", { date: text.moment(item.expiresAt, item.timeZone) })}
								</span>
							) : null}
						</div>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
							<MessageButton link="proposal" id={item.id} name={item.name} />
							<ProposalState status={item.status} reason={item.reason} />
						</div>
					</li>
				))}
			</ul>
		</section>
	);
}
