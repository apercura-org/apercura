"use client";

import { Button, Dialog, DialogTrigger, Notice } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { OPENINGS_PAGE_PATH } from "~/lib/openings-page-path";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { OpeningAnswers } from "./opening-answers";
import { OpeningFacts } from "./opening-facts";
import { OpeningForm } from "./opening-form";
import { OpeningBadge, useOpeningError, useOpeningText } from "./openings-shared";

type Outputs = inferRouterOutputs<AppRouter>["openings"]["ofPractice"];

/** An opening as its practice runs it: its state and the next step, the answers, its facts. */
export function PracticeOpening({
	organizationId,
	initial,
	form,
	labels,
	canEngage,
	notPublished,
	messaging,
	children,
}: {
	organizationId: string;
	initial: Outputs["get"];
	/** Null when the practice's page allows no opening any more: nothing to edit or publish. */
	form: Outputs["form"] | null;
	labels: LocumLabels;
	/** An assistant prepares openings; the owner and the practitioners accept a contact. */
	canEngage: boolean;
	/** The draft was just saved by a publication that was refused. */
	notPublished: boolean;
	/** Messages between professionals are on: an accepted contact may be written to here. */
	messaging: boolean;
	/** What the texts ask of the contract, rendered on the server. */
	children: ReactNode;
}) {
	const t = useTranslations("Openings.opening");
	const locale = toLocale(useLocale());
	const tAgenda = useTranslations("Agenda.common");
	const text = useOpeningText(labels);
	const errorText = useOpeningError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { data: opening } = useQuery({
		...trpc.openings.ofPractice.get.queryOptions({ organizationId, openingId: initial.id }),
		initialData: initial,
	});
	const show = useMutation(trpc.openings.ofPractice.show.mutationOptions());
	const end = useMutation(trpc.openings.ofPractice.end.mutationOptions());
	const [editing, setEditing] = useState(false);
	const [result, setResult] = useState<Result>(
		notPublished && initial.status === "draft"
			? { tone: "error", text: t("savedNotPublished") }
			: null,
	);
	const outcome = (done: string) => ({
		onSuccess: () => setResult({ tone: "success", text: done }),
		onError: (error: unknown) => setResult({ tone: "error", text: errorText(error) }),
		// A refusal may mean that what is printed is out of date: the page follows either way.
		onSettled: () => void queryClient.invalidateQueries({ queryKey: trpc.openings.pathKey() }),
	});

	if (editing && form) {
		return (
			<OpeningForm
				organizationId={organizationId}
				form={form}
				labels={labels}
				editing={opening}
				onSaved={() => {
					setEditing(false);
					setResult({ tone: "success", text: t("saved") });
				}}
				onClose={() => setEditing(false)}
			/>
		);
	}

	const target = { organizationId, openingId: opening.id, revision: opening.revision };
	const { status } = opening;
	const shown = status === "published" || status === "expired";
	const live = shown || status === "draft";

	const ending = (event: "fill" | "withdraw") => (
		<DialogTrigger>
			<Button intent="ink" isPending={end.isPending && end.variables.event === event}>
				{t(`${event}.action`)}
			</Button>
			<Dialog role="alertdialog" title={t(`${event}.title`)} closeLabel={tAgenda("close")}>
				{({ close }) => (
					<div className="flex flex-col gap-4">
						<p className="text-body text-ink">{t("endBody")}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent="ink"
								onPress={() => {
									close();
									end.mutate({ ...target, event }, outcome(t(`${event}.done`)));
								}}
							>
								{t(`${event}.action`)}
							</Button>
							<Button intent="ink" onPress={close}>
								{tAgenda("keep")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</DialogTrigger>
	);

	return (
		<div className="flex flex-col gap-12">
			<section aria-label={t("stateLabel")} className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<OpeningBadge status={status} />
					<p className="text-body text-ink">
						{status === "published" && opening.expiresAt
							? t("state.published", { date: text.date(opening.expiresAt) })
							: t(`state.${status as Exclude<typeof status, "published">}`)}
					</p>
				</div>
				{live ? (
					<p className="max-w-[65ch] text-body text-ink">
						{t(opening.isPublic ? "readers.public" : "readers.members")}{" "}
						{opening.showName ? null : t("readers.anonymous")}
						{form && opening.isPublic && status === "published" ? (
							<Link
								href={OPENINGS_PAGE_PATH}
								locale={practitionerPageLocale("FR", locale)}
								className="link flex min-h-11 w-fit items-center"
							>
								{t("readers.page")}
							</Link>
						) : null}
					</p>
				) : null}
				{form ? null : <Notice>{t("pageNotEligible")}</Notice>}
				<div className="flex flex-wrap gap-3">
					{form && status === "draft" ? (
						<Button
							intent="stamp"
							isPending={show.isPending}
							pendingLabel={t("publishing")}
							onPress={() => show.mutate({ ...target, event: "publish" }, outcome(t("published")))}
						>
							{t("publish")}
						</Button>
					) : null}
					{form && shown ? (
						<Button
							intent="stamp"
							isPending={show.isPending}
							pendingLabel={t("confirming")}
							onPress={() => show.mutate({ ...target, event: "confirm" }, outcome(t("confirmed")))}
						>
							{t("confirm")}
						</Button>
					) : null}
					{form && live ? (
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
					{shown ? ending("fill") : null}
					{live ? ending("withdraw") : null}
				</div>
				<ActionStatus result={result} />
			</section>

			{status === "draft" ? null : (
				<OpeningAnswers
					organizationId={organizationId}
					openingId={opening.id}
					labels={labels}
					canEngage={canEngage}
					messaging={messaging}
					showName={opening.showName}
				/>
			)}

			<OpeningFacts
				terms={opening}
				labels={labels}
				practitioner={form?.practitioner ?? null}
				town={null}
				withheld={false}
			/>
			{children}
		</div>
	);
}
