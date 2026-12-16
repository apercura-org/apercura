"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
	Notice,
	Tab,
	TabList,
	TabPanel,
	Tabs,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type Key, useState } from "react";
import { useTRPC } from "~/trpc/client";

const STATUSES = ["new", "contacted", "closed"] as const;
type Status = (typeof STATUSES)[number];

/** What an administrator may move a request to from each status. */
const NEXT: Record<Status, Status[]> = {
	new: ["contacted", "closed"],
	contacted: ["closed", "new"],
	closed: ["new"],
};

const FIELDS = ["organization", "role", "email", "need", "volume"] as const;
type Revealed = { id: string } & Record<(typeof FIELDS)[number], string>;

/**
 * The requests for access to the API, by status. Each one is decrypted on demand (an audited
 * action); the administrator answers from their own mailbox, then records it.
 */
export function AdminApiRequests() {
	const t = useTranslations("ProApi.admin.requests");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [status, setStatus] = useState<Status>("new");
	const [revealed, setRevealed] = useState<Revealed | null>(null);
	const queue = useQuery(trpc.proApi.admin.requests.queryOptions({ status }));
	const read = useMutation(
		trpc.proApi.admin.readRequest.mutationOptions({ onSuccess: (data) => setRevealed(data) }),
	);
	const move = useMutation(
		trpc.proApi.admin.setRequestStatus.mutationOptions({
			onSuccess: () => {
				setRevealed(null);
				void queryClient.invalidateQueries({ queryKey: trpc.proApi.admin.requests.queryKey() });
			},
		}),
	);
	const counts = queue.data?.counts;

	return (
		<div className="flex flex-col gap-6">
			{queue.isError || read.isError || move.isError ? (
				<Notice tone="error" title={t("failed")} />
			) : null}
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("auditNote")}</p>
			<Tabs
				selectedKey={status}
				onSelectionChange={(key: Key) => {
					setRevealed(null);
					setStatus(key as Status);
				}}
			>
				<TabList aria-label={t("tabsLabel")}>
					{STATUSES.map((item) => (
						<Tab key={item} id={item}>
							{t(`tabs.${item}`, { count: counts?.[item] ?? 0 })}
						</Tab>
					))}
				</TabList>
				{STATUSES.map((item) => (
					<TabPanel key={item} id={item} className="pt-6">
						{queue.data && queue.data.items.length === 0 ? (
							<EmptyState title={t(`empty.${item}`)} headingLevel={3} />
						) : (
							<div className="relative overflow-x-auto">
								<DataTable caption={t("caption")} captionHidden>
									<DataTableHeader>
										<DataTableHeaderCell>{t("columns.received")}</DataTableHeaderCell>
										<DataTableHeaderCell>{t("columns.request")}</DataTableHeaderCell>
										<DataTableHeaderCell>
											<span className="sr-only">{t("columns.actions")}</span>
										</DataTableHeaderCell>
									</DataTableHeader>
									<DataTableBody>
										{(queue.data?.items ?? []).map((request) => (
											<DataTableRow key={request.id}>
												<DataTableCell className="tabular text-meta">
													{format.dateTime(new Date(request.createdAt), {
														dateStyle: "medium",
														timeStyle: "short",
													})}
												</DataTableCell>
												<DataTableCell>
													{revealed?.id === request.id ? (
														<dl className="flex flex-col gap-2 text-meta">
															{FIELDS.map((field) => (
																<div key={field} className="flex flex-col">
																	<dt className="font-semibold text-ink">{t(`fields.${field}`)}</dt>
																	<dd className="whitespace-pre-line break-words text-ink">
																		{revealed[field]}
																	</dd>
																</div>
															))}
														</dl>
													) : (
														<span className="text-meta text-ink-muted">
															{t("sealed", { language: request.locale })}
														</span>
													)}
												</DataTableCell>
												<DataTableCell align="end">
													<div className="flex flex-wrap justify-end gap-2">
														<Button
															intent="quiet"
															isDisabled={read.isPending}
															onPress={() => read.mutate({ id: request.id })}
														>
															{t("read")}
														</Button>
														{NEXT[item].map((next) => (
															<Button
																key={next}
																intent={next === "new" ? "quiet" : "ink"}
																isDisabled={move.isPending}
																onPress={() => move.mutate({ id: request.id, status: next })}
															>
																{t(`move.${next}`)}
															</Button>
														))}
													</div>
												</DataTableCell>
											</DataTableRow>
										))}
									</DataTableBody>
								</DataTable>
							</div>
						)}
					</TabPanel>
				))}
			</Tabs>
		</div>
	);
}
