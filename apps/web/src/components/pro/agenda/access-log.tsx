"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Notice,
	SkeletonText,
} from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";

const KNOWN_PURPOSES = new Set([
	"agenda_list",
	"notify",
	"manage",
	"ics_feed",
	"decrypt_volume",
	"messages",
	"messages_list",
	"account_export",
	"locum_access",
	"locum_access_revoked",
	"locum_access_cancelled",
	"locum_access_closed",
	"locum_access_expired",
	"voice_calls",
	"agenda_handover",
	"agenda_received",
]);
const KNOWN_ACTIONS = new Set(["decrypt", "alert", "grant_access", "end_access", "receive"]);
/** A video consultation: its steps, and the name read to open it. */
const CALL_ACTIONS = new Set(["join_call", "admit_call", "end_call"]);
const CALL_PURPOSE = "video_call";
/** What was opened or closed is a window, not a number of records. */
const ACCESS_ACTIONS = new Set(["grant_access", "end_access"]);

/** The practice's access log, newest first, page by page (owners only). */
export function AccessLog({ organizationId }: { organizationId: string }) {
	const t = useTranslations("Agenda.log");
	const tCommon = useTranslations("Agenda.common");
	const tVideo = useTranslations("Teleconsultation.log");
	const format = useFormatter();
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.audit.list.infiniteQueryOptions(
			{ organizationId, limit: 50 },
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);

	if (query.isPending) {
		return <SkeletonText lines={6} label={t("title")} />;
	}
	if (query.isError) {
		return (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	const pages = query.data.pages;
	const events = pages.flatMap((page) => page.events);
	const alert = pages[0]?.latestAlert;
	const when = (date: Date) => format.dateTime(date, { dateStyle: "medium", timeStyle: "short" });
	/** The window of a temporary access, from the `from:` and `until:` fields of its event. */
	const accessWindow = (fields: readonly string[]) => {
		const at = (name: string) => {
			const value = fields.find((field) => field.startsWith(`${name}:`))?.slice(name.length + 1);
			return value ? when(new Date(value)) : "";
		};
		return t("accessWindow", { from: at("from"), until: at("until") });
	};
	const who = (event: (typeof events)[number]) => {
		if (event.userId) return event.userName ?? t("actor.unknown");
		if (event.actor === "patient") return t("actor.patient");
		return t("actor.system");
	};

	return (
		<div className="flex flex-col gap-6">
			{alert ? (
				<Notice tone="error">
					{t("alert", { date: when(alert.createdAt), name: alert.userName ?? t("actor.unknown") })}
				</Notice>
			) : null}
			{events.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<div
					className="overflow-x-auto"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: on a phone the table scrolls sideways, which the keyboard must reach.
					tabIndex={0}
				>
					{/* Names and reasons wrap anywhere, so the log fits beside the navigation. */}
					<DataTable className="[overflow-wrap:anywhere]">
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.when")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.who")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.what")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.why")}</DataTableHeaderCell>
							<DataTableHeaderCell align="end">{t("columns.records")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{events.map((event) => (
								<DataTableRow key={event.id}>
									<DataTableCell className="whitespace-nowrap tabular">
										{when(event.createdAt)}
									</DataTableCell>
									<DataTableCell>
										<span className="flex flex-col">
											<span className="font-semibold">{who(event)}</span>
											{event.userEmail ? (
												<span className="text-meta text-ink-muted">{event.userEmail}</span>
											) : null}
										</span>
									</DataTableCell>
									<DataTableCell>
										{KNOWN_ACTIONS.has(event.action)
											? t(`action.${event.action as "decrypt"}`)
											: CALL_ACTIONS.has(event.action)
												? tVideo(event.action as "join_call")
												: t("action.unknown", { action: event.action })}
									</DataTableCell>
									<DataTableCell>
										{KNOWN_PURPOSES.has(event.purpose)
											? t(`purpose.${event.purpose as "agenda_list"}`)
											: event.purpose === CALL_PURPOSE
												? tVideo("purpose")
												: t("purpose.unknown", { purpose: event.purpose })}
										{ACCESS_ACTIONS.has(event.action) ? (
											<span className="block text-meta text-ink-muted tabular">
												{accessWindow(event.fields)}
											</span>
										) : null}
									</DataTableCell>
									<DataTableCell align="end" className="whitespace-nowrap tabular">
										{event.action === "alert" || ACCESS_ACTIONS.has(event.action)
											? ""
											: t("records", { count: event.records })}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				</div>
			)}
			{query.hasNextPage ? (
				<div>
					<Button
						intent="ink"
						isPending={query.isFetchingNextPage}
						onPress={() => void query.fetchNextPage()}
					>
						{t("more")}
					</Button>
				</div>
			) : null}
		</div>
	);
}
