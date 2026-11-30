"use client";

import {
	Badge,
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
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type Key, useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";

const STATUSES = ["new", "contacted", "closed"] as const;
type Status = (typeof STATUSES)[number];

/** What an administrator may move a request to from each status. */
const NEXT: Record<Status, Status[]> = {
	new: ["contacted", "closed"],
	contacted: ["closed", "new"],
	closed: ["new"],
};

type Revealed = {
	id: string;
	name: string;
	email: string;
	phone: string | null;
	message: string;
};

/**
 * "I am this practitioner" contact requests, by status. Each one is decrypted on demand (an
 * audited action); the administrator answers by email from their own mailbox, then records it.
 */
export function AdminContacts() {
	const t = useTranslations("Admin.contacts");
	const format = useFormatter();
	const locale = toLocale(useLocale());
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [status, setStatus] = useState<Status>("new");
	const queue = useQuery(trpc.admin.contacts.queue.queryOptions({ status }));
	const [revealed, setRevealed] = useState<Revealed | null>(null);
	const read = useMutation(
		trpc.admin.contacts.read.mutationOptions({ onSuccess: (data) => setRevealed(data) }),
	);
	const move = useMutation(
		trpc.admin.contacts.setStatus.mutationOptions({
			onSuccess: () => {
				setRevealed(null);
				void queryClient.invalidateQueries({ queryKey: trpc.admin.contacts.queue.queryKey() });
			},
		}),
	);
	const date = (value: Date) =>
		format.dateTime(new Date(value), { dateStyle: "medium", timeStyle: "short" });
	const counts = queue.data?.counts;

	return (
		<div className="flex flex-col gap-6">
			{read.isError || move.isError ? <Notice tone="error" title={t("failed")} /> : null}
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
							<div className="overflow-x-auto">
								<DataTable caption={t("caption")} captionHidden>
									<DataTableHeader>
										<DataTableHeaderCell>{t("columns.page")}</DataTableHeaderCell>
										<DataTableHeaderCell>{t("columns.received")}</DataTableHeaderCell>
										<DataTableHeaderCell>
											<span className="sr-only">{t("columns.actions")}</span>
										</DataTableHeaderCell>
									</DataTableHeader>
									<DataTableBody>
										{(queue.data?.items ?? []).map((request) => (
											<DataTableRow key={request.id}>
												<DataTableCell>
													<Link
														href={{ pathname: "/praticien/[slug]", params: { slug: request.slug } }}
														// The page lives in its own market: a French one opens under France from `/ie`.
														locale={practitionerPageLocale(request.country, locale)}
														className="link"
													>
														{request.firstName} {request.lastName}
													</Link>
													<span className="block text-meta text-ink-muted tabular">
														{request.nationalId}
													</span>
													{request.claimStatus === "claimed" ? (
														<Badge tone="ink">{t("claimedNow")}</Badge>
													) : null}
													{revealed?.id === request.id ? (
														<dl className="mt-3 flex flex-col gap-2 text-meta">
															{[
																{ label: t("fields.name"), value: revealed.name },
																{ label: t("fields.email"), value: revealed.email },
																...(revealed.phone
																	? [{ label: t("fields.phone"), value: revealed.phone }]
																	: []),
																{ label: t("fields.message"), value: revealed.message },
															].map((line) => (
																<div key={line.label} className="flex flex-col">
																	<dt className="font-semibold text-ink">{line.label}</dt>
																	<dd className="whitespace-pre-line break-words text-ink">
																		{line.value}
																	</dd>
																</div>
															))}
														</dl>
													) : null}
												</DataTableCell>
												<DataTableCell className="tabular text-meta">
													{date(request.createdAt)}
												</DataTableCell>
												<DataTableCell align="end">
													<div className="flex flex-wrap justify-end gap-2">
														<Button intent="quiet" onPress={() => read.mutate({ id: request.id })}>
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
