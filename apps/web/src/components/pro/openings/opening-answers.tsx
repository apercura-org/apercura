"use client";

import { Button, Dialog, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { WriteFromAnswer } from "../messages/write-from-answer";
import { AnswerBadge, useOpeningError, useOpeningText } from "./openings-shared";

type Answer = inferRouterOutputs<AppRouter>["openings"]["ofPractice"]["answers"][number];

/** The answers an opening received: who, their page, what they wrote, and what to do with it. */
export function OpeningAnswers({
	organizationId,
	openingId,
	labels,
	canEngage,
	messaging,
	showName,
}: {
	organizationId: string;
	openingId: string;
	labels: LocumLabels;
	canEngage: boolean;
	messaging: boolean;
	/** The opening names its practitioner; writing would otherwise be what does. */
	showName: boolean;
}) {
	const t = useTranslations("Openings.received");
	const tCommon = useTranslations("Locum.common");
	const tAgenda = useTranslations("Agenda.common");
	const tMessaging = useTranslations("Messaging.opening");
	const locale = toLocale(useLocale());
	const text = useOpeningText(labels);
	const errorText = useOpeningError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const answers = useQuery(
		trpc.openings.ofPractice.answers.queryOptions({ organizationId, openingId }),
	);
	const accept = useMutation(trpc.openings.ofPractice.accept.mutationOptions());
	const decline = useMutation(trpc.openings.ofPractice.decline.mutationOptions());
	const [asking, setAsking] = useState<{ decision: "accept" | "decline"; to: Answer } | null>(null);
	const [result, setResult] = useState<Result>(null);

	const decide = (decision: "accept" | "decline", answer: Answer, close: () => void) =>
		(decision === "accept" ? accept : decline).mutate(
			{ organizationId, answerId: answer.id },
			{
				onSuccess: () =>
					setResult({
						tone: "success",
						text: t(decision === "accept" ? "accepted" : "declined", { name: answer.name }),
					}),
				onError: (error) => setResult({ tone: "error", text: errorText(error) }),
				onSettled: () => {
					close();
					void queryClient.invalidateQueries({ queryKey: trpc.openings.pathKey() });
				},
			},
		);

	return (
		<section aria-labelledby="opening-answers" className="flex flex-col gap-4">
			<h2 id="opening-answers" className="type-title text-ink">
				{t("heading")}
			</h2>
			{answers.isPending ? (
				<SkeletonText lines={3} label={t("heading")} />
			) : answers.isError ? (
				<Notice tone="error">{tCommon("loadFailed")}</Notice>
			) : answers.data.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<ul className="flex flex-col gap-8">
					{answers.data.map((item) => (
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
								<AnswerBadge status={item.status} />
							</div>
							{item.listingSlug ? (
								<p className="text-meta text-ink-muted">{text.occupation(item.listingSlug)}</p>
							) : null}
							{item.message ? (
								<p className="whitespace-pre-line break-words text-body text-ink">{item.message}</p>
							) : null}
							{item.email ? (
								<p className="text-body text-ink">
									{t("email")}{" "}
									<a href={`mailto:${item.email}`} className="link break-all">
										{item.email}
									</a>
								</p>
							) : null}
							{messaging && item.email ? (
								<WriteFromAnswer
									openingId={openingId}
									answerId={item.id}
									name={item.name}
									note={showName ? undefined : tMessaging("showsName")}
								/>
							) : null}
							{item.status === "pending" ? (
								<div className="flex flex-wrap gap-3">
									{canEngage ? (
										<Button
											intent="ink"
											aria-label={t("acceptLabel", { name: item.name })}
											onPress={() => setAsking({ decision: "accept", to: item })}
										>
											{t("accept")}
										</Button>
									) : null}
									<Button
										intent="quiet"
										aria-label={t("declineLabel", { name: item.name })}
										onPress={() => setAsking({ decision: "decline", to: item })}
									>
										{t("decline")}
									</Button>
								</div>
							) : null}
						</li>
					))}
				</ul>
			)}
			{!canEngage && answers.data?.some((item) => item.status === "pending") ? (
				<p className="text-meta text-ink-muted">{t("assistantNote")}</p>
			) : null}
			<ActionStatus result={result} />

			{asking ? (
				<Dialog
					role="alertdialog"
					title={t(`${asking.decision}Dialog.title`, { name: asking.to.name })}
					closeLabel={tAgenda("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setAsking(null);
					}}
				>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">{t(`${asking.decision}Dialog.body`)}</p>
							<div className="flex flex-wrap gap-3">
								<Button
									intent={asking.decision === "accept" ? "stamp" : "ink"}
									isPending={accept.isPending || decline.isPending}
									onPress={() => decide(asking.decision, asking.to, close)}
								>
									{t(`${asking.decision}Dialog.confirm`)}
								</Button>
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
