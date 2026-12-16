"use client";

import { Badge } from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import type { ColleagueLabels } from "~/lib/colleague-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { PagedList } from "../locum/locum-shared";
import { colleagueLine } from "./colleague-line";
import { ConversationRows } from "./conversation-parts";

type Item = inferRouterOutputs<AppRouter>["messaging"]["inbox"]["items"][number];

/** Every conversation of the reader, the requests to answer first, then the latest. */
export function Inbox({
	labels,
	writes,
}: {
	labels: Pick<ColleagueLabels, "occupations">;
	/** Whether the reader may write to colleagues: what an empty inbox says to do. */
	writes: boolean;
}) {
	const t = useTranslations("Messaging.inbox");
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.messaging.inbox.infiniteQueryOptions(
			{},
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<section aria-labelledby="inbox" className="flex flex-col gap-4">
			<h2 id="inbox" className="type-title text-ink">
				{t("heading")}
			</h2>
			<PagedList query={query} label={t("heading")}>
				{items.length === 0 ? (
					<p className="max-w-[65ch] text-body text-ink">
						{t(writes ? "none" : "noneOfReplacements")}
					</p>
				) : (
					<ConversationRows
						rows={items.map((item) => ({
							id: item.id,
							href: {
								pathname:
									item.module === "direct"
										? "/pro/messagerie/[id]"
										: "/pro/remplacements/messages/[id]",
								params: { id: item.id },
							},
							name: item.name,
							detail: colleagueLine(labels, item),
							unread: item.unread,
							badges: <Badges item={item} />,
							lastAt: item.lastAt,
							timeZone: item.timeZone,
						}))}
					/>
				)}
			</PagedList>
		</section>
	);
}

/** The module, when it is not this one, then where the conversation stands when nobody can write. */
function Badges({ item: { module, state } }: { item: Item }) {
	const t = useTranslations("Messaging.inbox");
	return (
		<>
			{module === "locum" ? <Badge>{t("replacement")}</Badge> : null}
			{state === "open" || state === "left" ? null : <Badge>{t(`state.${state}`)}</Badge>}
		</>
	);
}
