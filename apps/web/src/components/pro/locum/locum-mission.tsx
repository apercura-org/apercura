"use client";

import { Badge, Button, Dialog, DialogTrigger, Form, Notice, TextAreaField } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { applicationMessageSchema, LOCUM_FIELDS } from "~/lib/locum-schema";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FavouriteButton } from "./favourite-button";
import { type Result, useCivilDate, useLocumError } from "./locum-shared";
import { MessageButton } from "./message-button";
import { MissionFacts } from "./mission-facts";
import { ProposalAnswer } from "./proposal-answer";
import { useFocusInvalid } from "./use-focus-invalid";

type Mission = inferRouterOutputs<AppRouter>["locum"]["search"]["get"];

/** A mission as a locum reads it: the facts, their application, what to check before starting. */
export function LocumMission({
	initial,
	labels,
	children,
}: {
	initial: Mission;
	labels: LocumLabels;
	/** "Before you start", rendered on the server. */
	children: ReactNode;
}) {
	const t = useTranslations("Locum.apply");
	const tCommon = useTranslations("Locum.common");
	const trpc = useTRPC();
	const { data: mission } = useQuery({
		...trpc.locum.search.get.queryOptions({ missionId: initial.id }),
		initialData: initial,
	});
	const [kept, setKept] = useState<Result>(null);
	const { proposal, practice, replaced } = mission;
	// Asked directly, there is nothing to apply for: the answer above settles the mission.
	const asked = proposal?.status === "pending" || proposal?.status === "accepted";
	// The two sides may write once they have something in common, never before.
	const link = mission.application
		? ({ link: "application", id: mission.application.id } as const)
		: proposal
			? ({ link: "proposal", id: proposal.id } as const)
			: null;
	return (
		<div className="flex flex-col gap-12">
			{mission.urgent ? (
				<div>
					<Badge>{tCommon("urgent")}</Badge>
				</div>
			) : null}
			<MissionFacts
				terms={mission}
				labels={labels}
				replacedName={mission.replaced?.name ?? null}
				distanceKm={mission.distanceKm}
			/>
			{replaced && (link || mission.open || practice.favourite) ? (
				<div className="flex flex-col items-start gap-2">
					{link ? <MessageButton {...link} name={replaced.name} /> : null}
					{mission.open || practice.favourite ? (
						<FavouriteButton
							target={{ practiceId: practice.organizationId }}
							name={replaced.name}
							kept={practice.favourite}
							onDone={setKept}
						/>
					) : null}
					{kept ? <ActionStatus result={kept} /> : null}
				</div>
			) : null}
			{children}
			{proposal ? <ProposalAnswer mission={mission} proposal={proposal} labels={labels} /> : null}
			{asked && !mission.application ? null : (
				<section aria-labelledby="locum-apply" className="flex max-w-3xl flex-col gap-4">
					<h2 id="locum-apply" className="type-title text-ink">
						{t("heading")}
					</h2>
					<MyApplication mission={mission} />
				</section>
			)}
		</div>
	);
}

/** Where the person stands on this mission, and what they can do about it. */
function MyApplication({ mission }: { mission: Mission }) {
	const t = useTranslations("Locum.apply");
	const tCommon = useTranslations("Locum.common");
	const tAgenda = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const { shortDay } = useCivilDate();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { form, focusInvalid } = useFocusInvalid();
	const send = useMutation(trpc.locum.applications.send.mutationOptions());
	const withdraw = useMutation(trpc.locum.applications.withdraw.mutationOptions());
	const confirm = useMutation(trpc.locum.applications.confirmTerms.mutationOptions());
	const [message, setMessage] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
	const outcome = (text: string) => ({
		onSuccess: () => {
			setResult({ tone: "success", text });
			void refresh();
		},
		onError: (error: unknown) => {
			setResult({ tone: "error", text: errorText(error) });
			// What is printed may be out of date: the refusal says so, the page follows.
			void refresh();
		},
	});

	const { application } = mission;
	const live = application?.status === "pending" || application?.status === "accepted";
	const parsed = applicationMessageSchema.safeParse(message);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		send.mutate(
			{ missionId: mission.id, revision: mission.revision, message: parsed.data },
			outcome(t("sent")),
		);
	};

	return (
		<>
			{application ? (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge>{tCommon(`applicationStatus.${application.status}`)}</Badge>
						<p className="text-body text-ink">
							{application.status === "rejected" && application.reason
								? tCommon(`reason.${application.reason as "declined"}`)
								: t(`state.${application.status}`)}
						</p>
					</div>
					{live && application.message ? (
						<p className="whitespace-pre-line break-words text-body text-ink-muted">
							{application.message}
						</p>
					) : null}
					{application.status === "accepted" ? (
						<p className="text-body">
							<Link href={PRO_ROUTES.locum} className="link">
								{t("seeReplacements")}
							</Link>
						</p>
					) : null}
				</div>
			) : null}

			{application?.status === "pending" ? (
				<div className="flex flex-col gap-4">
					{application.termsCurrent ? null : <Notice>{t("termsChanged")}</Notice>}
					<div className="flex flex-wrap gap-3">
						{application.termsCurrent ? null : (
							<Button
								intent="stamp"
								isPending={confirm.isPending}
								onPress={() =>
									confirm.mutate(
										{ applicationId: application.id, revision: mission.revision },
										outcome(t("termsConfirmed")),
									)
								}
							>
								{t("confirmTerms")}
							</Button>
						)}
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
													withdraw.mutate(
														{ applicationId: application.id },
														outcome(t("withdrawn")),
													);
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
				</div>
			) : null}

			{live || application?.reason === "declined" ? null : !mission.open ? (
				<p className="text-body text-ink">{t("closed")}</p>
			) : mission.refusal ? (
				<p className="text-body text-ink">
					{t(`refusal.${mission.refusal}`, {
						date: mission.licenceUntil ? shortDay(mission.licenceUntil) : "",
					})}
				</p>
			) : (
				<div ref={form}>
					<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
						<TextAreaField
							label={t("message")}
							description={t("messageHint")}
							value={message}
							onChange={setMessage}
							maxLength={LOCUM_FIELDS.message}
							rows={5}
							isInvalid={submitted && !parsed.success}
							errorMessage={t("messageInvalid")}
						/>
						<p className="max-w-[65ch] text-meta text-ink-muted">
							{t(mission.licenceUntil ? "sharedStudent" : "shared")}
						</p>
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
