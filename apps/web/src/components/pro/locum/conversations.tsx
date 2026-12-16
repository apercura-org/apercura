"use client";

import { Badge } from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type ComponentProps, useId } from "react";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ConversationRows } from "../messages/conversation-parts";
import { PagedList } from "./locum-shared";

type Page = inferRouterOutputs<AppRouter>["locum"]["messages"]["mine"];

const next = { getNextPageParam: (page: Page) => page.nextCursor ?? undefined };

/** The caller's conversations as a locum, with what they have not read in the first ones. */
export function useMyConversations() {
	const trpc = useTRPC();
	const query = useInfiniteQuery(trpc.locum.messages.mine.infiniteQueryOptions({}, next));
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	return { query, items, unread: items.reduce((sum, item) => sum + item.unread, 0) };
}

/** Under the locum's tab, which names it. */
export function MyConversations() {
	const t = useTranslations("Locum.messages");
	const { query, items } = useMyConversations();
	return <Conversations query={query} items={items} none={t("noneAsLocum")} />;
}

/** The practice's, shared by the members who may write for it. */
export function PracticeConversations({ organizationId }: { organizationId: string }) {
	const t = useTranslations("Locum.messages");
	const id = useId();
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.messages.ofPractice.infiniteQueryOptions({ organizationId }, next),
	);
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<h3 id={id} className="type-subtitle text-ink">
				{t("heading")}
			</h3>
			<Conversations
				query={query}
				items={query.data?.pages.flatMap((page) => page.items) ?? []}
				none={t("noneForPractice")}
			/>
		</section>
	);
}

function Conversations({
	query,
	items,
	none,
}: {
	query: ComponentProps<typeof PagedList>["query"];
	items: Page["items"];
	none: string;
}) {
	const t = useTranslations("Locum.messages");
	return (
		<PagedList query={query} label={t("heading")}>
			{items.length === 0 ? (
				<p className="max-w-[65ch] text-body text-ink">{none}</p>
			) : (
				<ConversationRows
					rows={items.map((item) => ({
						id: item.id,
						href: { pathname: "/pro/remplacements/messages/[id]", params: { id: item.id } },
						name: item.other,
						unread: item.unread,
						badges: item.state === "closed" ? <Badge>{t("closedBadge")}</Badge> : null,
						lastAt: item.lastAt,
						timeZone: item.timeZone,
					}))}
				/>
			)}
		</PagedList>
	);
}
