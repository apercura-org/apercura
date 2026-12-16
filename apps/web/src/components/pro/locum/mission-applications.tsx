"use client";

import { Badge, Button, Dialog, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link, useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FavouriteButton } from "./favourite-button";
import { type Result, useLocumError, useLocumText } from "./locum-shared";
import { MessageButton } from "./message-button";

type Outputs = inferRouterOutputs<AppRouter>["locum"]["missions"];
type Application = Outputs["applications"][number];

/** What the applicant wrote, under its name; nothing when they left it empty. */
function ApplicantText({ label, value }: { label: string; value: string | null }) {
	return value ? (
		<div className="flex flex-col gap-1">
			<dt className="text-meta text-ink-muted">{label}</dt>
			<dd className="whitespace-pre-line break-words text-body text-ink">{value}</dd>
		</div>
	) : null;
}

/** The applications a mission received, with the answers the practice can give. */
export function MissionApplications({
	organizationId,
	mission,
	labels,
	canEngage,
}: {
	organizationId: string;
	mission: Pick<Outputs["get"], "id" | "status" | "revision">;
	labels: LocumLabels;
	canEngage: boolean;
}) {
	const t = useTranslations("Locum.received");
	const tCommon = useTranslations("Locum.common");
	const tAgenda = useTranslations("Agenda.common");
	const locale = toLocale(useLocale());
	const text = useLocumText(labels);
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const applications = useQuery(
		trpc.locum.missions.applications.queryOptions({ organizationId, missionId: mission.id }),
	);
	const accept = useMutation(trpc.locum.applications.accept.mutationOptions());
	const decline = useMutation(trpc.locum.applications.decline.mutationOptions());
	const [asking, setAsking] = useState<{ answer: "accept" | "decline"; to: Application } | null>(
		null,
	);
	const [result, setResult] = useState<Result>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
	const failed = (error: unknown) => {
		setResult({ tone: "error", text: errorText(error) });
		void refresh();
	};

	const onAccept = (application: Application, close: () => void) =>
		accept.mutate(
			{ organizationId, applicationId: application.id, revision: mission.revision },
			{
				onSuccess: (answer) => {
					close();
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
						text: t("unavailable", {
							name: application.name,
							dates: answer.dates.map(text.shortDay).join(", "),
						}),
					});
				},
				onError: (error) => {
					close();
					failed(error);
				},
			},
		);

	const onDecline = (application: Application, close: () => void) =>
		decline.mutate(
			{ organizationId, applicationId: application.id },
			{
				onSuccess: () => {
					close();
					setResult({ tone: "success", text: t("declined", { name: application.name }) });
					void refresh();
				},
				onError: (error) => {
					close();
					failed(error);
				},
			},
		);

	return (
		<section aria-labelledby="locum-applications" className="flex flex-col gap-4">
			<h2 id="locum-applications" className="type-title text-ink">
				{t("heading")}
			</h2>
			{applications.isPending ? (
				<SkeletonText lines={3} label={t("heading")} />
			) : applications.isError ? (
				<Notice tone="error">{tCommon("loadFailed")}</Notice>
			) : applications.data.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<ul className="flex flex-col gap-8">
					{applications.data.map((item) => (
						<li key={item.id} className="flex max-w-3xl flex-col gap-2">
							<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
								<h3 className="type-subtitle text-ink">
									<Link
										href={{ pathname: "/praticien/[slug]", params: { slug: item.slug } }}
										locale={practitionerPageLocale("FR", locale)}
										className="link"
									>
										{item.name}
									</Link>
								</h3>
								<Badge>{tCommon(`applicationStatus.${item.status}`)}</Badge>
								<MessageButton link="application" id={item.id} name={item.name} />
								<FavouriteButton
									target={{ organizationId, profileId: item.profileId }}
									name={item.name}
									kept={item.favourite}
									onDone={setResult}
								/>
							</div>
							<p className="text-meta text-ink-muted">
								{[
									item.listingSlug ? text.occupation(item.listingSlug) : null,
									item.town,
									item.distanceKm === null ? null : t("distance", { km: item.distanceKm }),
								]
									.filter(Boolean)
									.join(" · ")}
							</p>
							{item.status === "rejected" && item.reason ? (
								<p className="text-meta text-ink-muted">
									{tCommon(`reason.${item.reason as "declined"}`)}
								</p>
							) : null}
							{item.message || item.software.length > 0 || item.presentation ? (
								<dl className="flex flex-col gap-3">
									<ApplicantText label={t("message")} value={item.message} />
									<ApplicantText
										label={t("software")}
										value={item.software
											.map(({ name, usedByMission }) =>
												usedByMission ? t("softwareUsed", { name }) : name,
											)
											.join(", ")}
									/>
									<ApplicantText label={t("presentation")} value={item.presentation} />
								</dl>
							) : null}
							{item.status === "pending" && mission.status === "open" ? (
								<>
									{item.termsCurrent ? null : (
										<p className="text-body text-ink">{t("termsPending")}</p>
									)}
									<div className="flex flex-wrap gap-3">
										{canEngage && item.termsCurrent ? (
											<Button
												intent="ink"
												aria-label={t("acceptLabel", { name: item.name })}
												onPress={() => setAsking({ answer: "accept", to: item })}
											>
												{t("accept")}
											</Button>
										) : null}
										<Button
											intent="quiet"
											aria-label={t("declineLabel", { name: item.name })}
											onPress={() => setAsking({ answer: "decline", to: item })}
										>
											{t("decline")}
										</Button>
									</div>
								</>
							) : null}
						</li>
					))}
				</ul>
			)}
			{!canEngage && applications.data?.some((item) => item.status === "pending") ? (
				<p className="text-meta text-ink-muted">{t("assistantNote")}</p>
			) : null}
			<ActionStatus result={result} />

			{asking ? (
				<Dialog
					role="alertdialog"
					title={t(`${asking.answer}Dialog.title`, { name: asking.to.name })}
					closeLabel={tAgenda("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setAsking(null);
					}}
				>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">{t(`${asking.answer}Dialog.body`)}</p>
							<div className="flex flex-wrap gap-3">
								{asking.answer === "accept" ? (
									<Button
										intent="stamp"
										isPending={accept.isPending}
										onPress={() => onAccept(asking.to, close)}
									>
										{t("acceptDialog.confirm")}
									</Button>
								) : (
									<Button
										intent="ink"
										isPending={decline.isPending}
										onPress={() => onDecline(asking.to, close)}
									>
										{t("declineDialog.confirm")}
									</Button>
								)}
								<Button intent="ink" onPress={close}>
									{tAgenda("close")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			) : null}
		</section>
	);
}
