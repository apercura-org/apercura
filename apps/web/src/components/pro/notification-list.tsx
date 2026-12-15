"use client";

import { Badge, Button, EmptyState, Notice } from "@apercura/ui";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRef } from "react";
import { LOCALE_PREFIXES, toLocale } from "~/i18n/locales";
import { useTRPC } from "~/trpc/client";

/** The account's notifications, newest first, each opening the page it is about. */
export function NotificationList() {
	const t = useTranslations("Notifications.list");
	const format = useFormatter();
	const locale = toLocale(useLocale());
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const heading = useRef<HTMLHeadingElement>(null);
	const list = useInfiniteQuery(
		trpc.notifications.list.infiniteQueryOptions(
			{ locale },
			{ getNextPageParam: (page) => page.next ?? undefined },
		),
	);
	const markRead = useMutation(
		trpc.notifications.markRead.mutationOptions({
			onSuccess: () =>
				Promise.all([
					queryClient.invalidateQueries({ queryKey: trpc.notifications.list.pathKey() }),
					queryClient.invalidateQueries({ queryKey: trpc.notifications.unread.queryKey() }),
				]),
		}),
	);
	const items = list.data?.pages.flatMap((page) => page.items) ?? [];
	const unread = items.some((item) => item.readAt === null);

	return (
		<section aria-labelledby="notifications-list" className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
				<h2
					id="notifications-list"
					ref={heading}
					tabIndex={-1}
					className="type-title text-ink outline-none"
				>
					{t("heading")}
				</h2>
				{unread ? (
					<Button
						intent="ink"
						isDisabled={markRead.isPending}
						onPress={() => {
							// The button goes once everything is read: the focus must not go with it.
							markRead.mutate({}, { onSuccess: () => heading.current?.focus() });
						}}
					>
						{t("markAll")}
					</Button>
				) : null}
			</div>
			<p role="status" className="sr-only">
				{items.length > 0 && !unread ? t("allRead") : ""}
			</p>
			{list.isError || markRead.isError ? (
				<Notice tone="error" title={t("loadFailed")}>
					<Button intent="quiet" onPress={() => void list.refetch()}>
						{t("retry")}
					</Button>
				</Notice>
			) : null}
			{list.isPending ? (
				<p role="status" className="text-body text-ink-muted">
					{t("loading")}
				</p>
			) : null}
			{list.isSuccess && items.length === 0 ? (
				<EmptyState title={t("emptyTitle")} description={t("emptyBody")} headingLevel={3} />
			) : null}
			{items.length > 0 ? (
				<ul className="flex flex-col divide-y divide-rule-soft border-rule-soft border-y">
					{items.map((item) => (
						<li key={item.id} className="flex flex-col gap-1 py-4">
							<div className="flex flex-wrap items-center gap-x-3">
								{/* Next.js's own link: a notification's page is data, not a typed route. */}
								<NextLink
									prefetch={false}
									id={`notification-${item.id}`}
									href={`${LOCALE_PREFIXES[locale]}${item.path}`}
									className="link inline-flex min-h-11 items-center font-semibold text-body"
									onClick={() => {
										if (item.readAt === null) markRead.mutate({ id: item.id });
									}}
								>
									{item.title}
								</NextLink>
								{item.readAt === null ? <Badge tone="ink">{t("unread")}</Badge> : null}
							</div>
							<p className="max-w-[65ch] text-body text-ink">{item.body}</p>
							<div className="flex flex-wrap items-center justify-between gap-x-6">
								<time
									dateTime={item.createdAt.toISOString()}
									className="text-ink-muted text-meta tabular"
								>
									{format.dateTime(item.createdAt, { dateStyle: "medium", timeStyle: "short" })}
								</time>
								{item.readAt === null ? (
									<Button
										intent="quiet"
										className="-mx-3"
										aria-label={t("markReadLabel", { title: item.title })}
										isDisabled={markRead.isPending}
										onPress={() =>
											markRead.mutate(
												{ id: item.id },
												{
													onSuccess: () =>
														document.getElementById(`notification-${item.id}`)?.focus(),
												},
											)
										}
									>
										{t("markRead")}
									</Button>
								) : null}
							</div>
						</li>
					))}
				</ul>
			) : null}
			{list.hasNextPage ? (
				<div>
					<Button
						intent="ink"
						isPending={list.isFetchingNextPage}
						pendingLabel={t("loading")}
						onPress={() => void list.fetchNextPage()}
					>
						{t("more")}
					</Button>
				</div>
			) : null}
			<p className="text-ink-muted text-meta">{t("retention")}</p>
		</section>
	);
}
