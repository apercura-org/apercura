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
	Dialog,
	Notice,
	SkeletonText,
} from "@apercura/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPC } from "~/trpc/client";
import { sectionHeading } from "../agenda/agenda-shared";

/** Every call with what it came to. Who called is not known here: a message or the agenda says it. */
export function AssistantCalls({ organizationId }: { organizationId: string }) {
	const t = useTranslations("VoiceAssistant.page.calls");
	const tPage = useTranslations("VoiceAssistant.page");
	const format = useFormatter();
	const trpc = useTRPC();
	const [opened, setOpened] = useState<string | null>(null);
	const query = useInfiniteQuery(
		trpc.voice.calls.infiniteQueryOptions(
			{ organizationId },
			{ getNextPageParam: (page) => page.nextBefore ?? undefined },
		),
	);
	const calls = query.data?.pages.flatMap((page) => page.calls) ?? [];
	const date = (value: Date) => format.dateTime(value, { dateStyle: "medium", timeStyle: "short" });
	return (
		<section aria-labelledby="assistant-calls" className="flex flex-col gap-4">
			<h2 id="assistant-calls" className={sectionHeading}>
				{t("heading")}
			</h2>
			{query.isPending ? (
				<SkeletonText lines={4} label={t("heading")} />
			) : query.isError ? (
				<Notice tone="error">{t("loadFailed")}</Notice>
			) : calls.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<DataTable stacked caption={t("heading")} captionHidden>
					<DataTableHeader>
						<DataTableHeaderCell>{t("columns.when")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.duration")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.outcome")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.transcript")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{calls.map((call) => {
							const seconds = call.endedAt
								? Math.round((call.endedAt.getTime() - call.startedAt.getTime()) / 1000)
								: null;
							return (
								<DataTableRow key={call.id}>
									<DataTableCell label={t("columns.when")} className="tabular">
										{date(call.startedAt)}
									</DataTableCell>
									<DataTableCell label={t("columns.duration")} className="tabular">
										{seconds === null
											? t("underWay")
											: t("duration", {
													minutes: Math.floor(seconds / 60),
													seconds: seconds % 60,
												})}
									</DataTableCell>
									<DataTableCell label={t("columns.outcome")}>
										{call.outcome ? (
											<Badge tone={call.outcome === "emergency" ? "error" : "ink"}>
												{t(`outcome.${call.outcome}`)}
											</Badge>
										) : null}
									</DataTableCell>
									<DataTableCell label={t("columns.transcript")}>
										{call.transcriptUntil ? (
											<Button
												intent="quiet"
												aria-label={t("readNamed", { date: date(call.startedAt) })}
												onPress={() => setOpened(call.id)}
											>
												{t("read")}
											</Button>
										) : (
											t("noTranscript")
										)}
									</DataTableCell>
								</DataTableRow>
							);
						})}
					</DataTableBody>
				</DataTable>
			)}
			{query.hasNextPage ? (
				<div>
					<Button
						intent="ink"
						isPending={query.isFetchingNextPage}
						pendingLabel={tPage("pending")}
						onPress={() => void query.fetchNextPage()}
					>
						{t("more")}
					</Button>
				</div>
			) : null}
			{opened ? (
				<Transcript
					organizationId={organizationId}
					callId={opened}
					onClose={() => setOpened(null)}
				/>
			) : null}
		</section>
	);
}

function Transcript({
	organizationId,
	callId,
	onClose,
}: {
	organizationId: string;
	callId: string;
	onClose: () => void;
}) {
	const t = useTranslations("VoiceAssistant.page");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const query = useQuery(trpc.voice.transcript.queryOptions({ organizationId, callId }));
	return (
		<Dialog
			title={t("calls.transcriptTitle")}
			closeLabel={tCommon("close")}
			isOpen
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			{query.isPending ? (
				<SkeletonText lines={6} label={t("calls.transcriptTitle")} />
			) : query.isError ? (
				<Notice tone="error">{t("calls.transcriptGone")}</Notice>
			) : (
				<ol className="flex flex-col gap-3">
					{query.data.map((line, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a transcript never changes.
						<li key={index} className="text-body text-ink">
							<span className="font-semibold">{t(`speaker.${line.who}`)}</span> {line.text}
						</li>
					))}
				</ol>
			)}
		</Dialog>
	);
}
