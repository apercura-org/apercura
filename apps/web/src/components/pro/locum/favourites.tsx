"use client";

import { Button, Notice, SkeletonText } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { FavouriteButton, type FavouriteTarget } from "./favourite-button";
import { type Result, useLocumText } from "./locum-shared";

type Favourite = inferRouterOutputs<AppRouter>["locum"]["favourites"]["practices"][number];

/** The locums a practice keeps in mind. */
export function FavouriteLocums({
	organizationId,
	labels,
}: {
	organizationId: string;
	labels: LocumLabels;
}) {
	const trpc = useTRPC();
	const query = useQuery(trpc.locum.favourites.locums.queryOptions({ organizationId }));
	return (
		<Favourites
			whom="locums"
			query={query}
			labels={labels}
			target={(item) => ({ organizationId, profileId: item.id })}
		/>
	);
}

/** The practices a locum keeps in mind. */
export function FavouritePractices({ labels }: { labels: LocumLabels }) {
	const trpc = useTRPC();
	const query = useQuery(trpc.locum.favourites.practices.queryOptions());
	return (
		<Favourites
			whom="practices"
			query={query}
			labels={labels}
			target={(item) => ({ practiceId: item.id })}
		/>
	);
}

function Favourites({
	whom,
	query,
	labels,
	target,
}: {
	whom: "locums" | "practices";
	query: { data?: Favourite[]; isPending: boolean; isError: boolean; refetch: () => unknown };
	labels: LocumLabels;
	target: (item: Favourite) => FavouriteTarget;
}) {
	const t = useTranslations("Locum.favourites");
	const tCommon = useTranslations("Locum.common");
	const tAgenda = useTranslations("Agenda.common");
	const locale = toLocale(useLocale());
	const text = useLocumText(labels);
	const id = useId();
	const [result, setResult] = useState<Result>(null);
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h3 id={id} className="type-subtitle text-ink">
					{t(`${whom}.heading`)}
				</h3>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t(`${whom}.lead`)}</p>
			</div>
			{query.isPending ? (
				<SkeletonText lines={2} label={t(`${whom}.heading`)} />
			) : query.isError || !query.data ? (
				<Notice tone="error">
					{tCommon("loadFailed")}{" "}
					<Button intent="quiet" onPress={() => void query.refetch()}>
						{tAgenda("retry")}
					</Button>
				</Notice>
			) : query.data.length === 0 ? (
				<p className="text-body text-ink">{t(`${whom}.none`)}</p>
			) : (
				<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
					{query.data.map((item) => (
						<li
							key={item.id}
							className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3"
						>
							<div className="flex min-w-0 flex-col">
								<Link
									href={{ pathname: "/praticien/[slug]", params: { slug: item.slug } }}
									locale={practitionerPageLocale("FR", locale)}
									className="link w-fit"
								>
									{item.name}
								</Link>
								{item.listingSlug ? (
									<span className="text-meta text-ink-muted">
										{text.occupation(item.listingSlug)}
									</span>
								) : null}
								{item.lastEngagement ? (
									<Link
										href={{
											pathname: "/pro/remplacements/engagements/[id]",
											params: { id: item.lastEngagement.id },
										}}
										className="link w-fit text-meta"
									>
										{t("last", {
											period: text.period(item.lastEngagement.startsOn, item.lastEngagement.endsOn),
										})}
									</Link>
								) : null}
							</div>
							<FavouriteButton target={target(item)} name={item.name} kept onDone={setResult} />
						</li>
					))}
				</ul>
			)}
			{result ? <ActionStatus result={result} /> : <div aria-live="polite" />}
		</section>
	);
}
