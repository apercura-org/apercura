"use client";

import { Button, Dialog, Fact, FactList, Form, Notice, TextField } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { cancelReasonSchema, LOCUM_FIELDS } from "~/lib/locum-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FavouriteButton } from "./favourite-button";
import { StudentLine } from "./locum-person";
import { EngagementBadge, type Result, useLocumError } from "./locum-shared";
import { MessageButton } from "./message-button";
import { MissionFacts } from "./mission-facts";
import { useFocusInvalid } from "./use-focus-invalid";

type Engagement = inferRouterOutputs<AppRouter>["locum"]["engagements"]["get"];

/** A confirmed replacement, read by either side: its state, the contacts, the agreed terms. */
export function EngagementView({
	initial,
	organizationId,
	labels,
	canEngage,
	children,
}: {
	initial: Engagement;
	/** Set on the practice's side. */
	organizationId: string | null;
	labels: LocumLabels;
	canEngage: boolean;
	/** "Before you start", rendered on the server. */
	children: ReactNode;
}) {
	const t = useTranslations("Locum.engagement");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result>(null);
	const locumQuery = useQuery({
		...trpc.locum.engagements.get.queryOptions({ engagementId: initial.id }),
		initialData: initial,
		enabled: organizationId === null,
	});
	const practiceQuery = useQuery({
		...trpc.locum.engagements.getForPractice.queryOptions({
			organizationId: organizationId ?? "",
			engagementId: initial.id,
		}),
		initialData: initial,
		enabled: organizationId !== null,
	});
	const engagement = organizationId === null ? locumQuery.data : practiceQuery.data;
	const { contacts, cancelled } = engagement;
	const other = engagement.side === "practice" ? engagement.locumName : engagement.replacedName;

	return (
		<div className="flex flex-col gap-12">
			<section aria-label={t("stateLabel")} className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<EngagementBadge status={engagement.status} />
					<p className="text-body text-ink">{t(`state.${engagement.status}`)}</p>
				</div>
				{engagement.student?.ended ? (
					<Notice title={t("licenceEnded.title")}>
						<StudentLine student={engagement.student} />
						<p>{t("licenceEnded.body")}</p>
					</Notice>
				) : (
					<StudentLine student={engagement.student} />
				)}
				{cancelled ? (
					<div className="flex max-w-[65ch] flex-col gap-1">
						<p className="text-body text-ink">
							{t(cancelled.by === "locum" ? "cancelledByLocum" : "cancelledByPractice", {
								date: format.dateTime(cancelled.at, {
									timeZone: "Europe/Paris",
									day: "numeric",
									month: "long",
									year: "numeric",
								}),
							})}
						</p>
						<p className="break-words text-body text-ink">
							{cancelled.reason
								? t("cancelReason", { reason: cancelled.reason })
								: cancelled.cause && cancelled.cause !== "requested"
									? t(`cancelCause.${cancelled.cause as "account_closed"}`)
									: null}
						</p>
					</div>
				) : null}
				{organizationId && engagement.missionId ? (
					<p className="text-body">
						<Link
							href={{
								pathname: "/pro/remplacements/missions/[id]",
								params: { id: engagement.missionId },
							}}
							className="link"
						>
							{cancelled ? t("reopenMission") : t("seeMission")}
						</Link>
					</p>
				) : null}
				{cancelled ? null : (
					<p className="text-body">
						<Link
							href={{
								pathname: "/pro/remplacements/engagements/[id]/passation",
								params: { id: engagement.id },
							}}
							className="link inline-flex min-h-11 items-center font-semibold"
						>
							{t(organizationId ? "handoverPractice" : "handoverLocum")}
						</Link>
					</p>
				)}
				<div className="flex flex-wrap gap-3">
					{engagement.status === "confirmed" && canEngage ? (
						<CancelEngagement
							engagementId={engagement.id}
							organizationId={organizationId}
							onDone={(outcome) => {
								setResult(outcome);
								void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
							}}
						/>
					) : null}
					{engagement.other ? (
						<MessageButton link="engagement" id={engagement.id} name={other} />
					) : null}
					{engagement.other ? (
						<FavouriteButton
							target={
								organizationId
									? { organizationId, profileId: engagement.other.id }
									: { practiceId: engagement.other.id }
							}
							name={other}
							kept={engagement.other.favourite}
							onDone={setResult}
						/>
					) : null}
				</div>
				<ActionStatus result={result} />
			</section>

			<section aria-labelledby="locum-contacts" className="flex flex-col gap-4">
				<h2 id="locum-contacts" className="type-title text-ink">
					{t("contacts.heading", { name: other })}
				</h2>
				{contacts ? (
					<>
						<FactList missing={(missing) => t("contacts.missing", { labels: missing })}>
							<Fact
								label={t("contacts.email")}
								value={
									<a href={`mailto:${contacts.email}`} className="link break-all">
										{contacts.email}
									</a>
								}
							/>
							{engagement.side === "practice" ? (
								<Fact
									label={t("contacts.phone")}
									value={
										contacts.phone ? (
											<a href={`tel:${contacts.phone}`} className="link tabular">
												{contacts.phone}
											</a>
										) : null
									}
								/>
							) : null}
						</FactList>
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("contacts.until")}</p>
					</>
				) : (
					<p className="max-w-[65ch] text-body text-ink">{t("contacts.gone")}</p>
				)}
			</section>

			<MissionFacts terms={engagement} labels={labels} replacedName={engagement.replacedName} />
			{children}
		</div>
	);
}

/** Ending a replacement: the reason is asked because the other side reads it. */
function CancelEngagement({
	engagementId,
	organizationId,
	onDone,
}: {
	engagementId: string;
	organizationId: string | null;
	onDone: (result: Result) => void;
}) {
	const t = useTranslations("Locum.engagement");
	const tCommon = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const asLocum = useMutation(trpc.locum.engagements.cancel.mutationOptions());
	const asPractice = useMutation(trpc.locum.engagements.cancelForPractice.mutationOptions());
	const [isOpen, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const parsed = cancelReasonSchema.safeParse(reason);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		const callbacks = {
			onSuccess: () => {
				setOpen(false);
				onDone({ tone: "success", text: t("cancelledNow") });
			},
			onError: (error: unknown) => {
				setOpen(false);
				onDone({ tone: "error", text: errorText(error) });
			},
		};
		if (organizationId) {
			asPractice.mutate({ organizationId, engagementId, reason: parsed.data }, callbacks);
		} else {
			asLocum.mutate({ engagementId, reason: parsed.data }, callbacks);
		}
	};

	return (
		<div>
			<Button intent="ink" onPress={() => setOpen(true)}>
				{t("cancel")}
			</Button>
			<Dialog
				title={t("cancelDialog.title")}
				closeLabel={tCommon("close")}
				isOpen={isOpen}
				onOpenChange={setOpen}
			>
				{({ close }) => (
					<div ref={form}>
						<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
							<p className="text-body text-ink">{t("cancelDialog.body")}</p>
							<TextField
								label={t("cancelDialog.reason")}
								description={t("cancelDialog.reasonHint")}
								value={reason}
								onChange={setReason}
								maxLength={LOCUM_FIELDS.cancelReason}
								isRequired
								isInvalid={submitted && !parsed.success}
								errorMessage={t("cancelDialog.reasonInvalid")}
							/>
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									type="submit"
									isPending={asLocum.isPending || asPractice.isPending}
								>
									{t("cancelDialog.confirm")}
								</Button>
								<Button intent="ink" onPress={close}>
									{tCommon("keep")}
								</Button>
							</div>
						</Form>
					</div>
				)}
			</Dialog>
		</div>
	);
}
