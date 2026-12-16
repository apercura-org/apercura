"use client";

import {
	Button,
	buttonClass,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
	Notice,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";

type Queue = inferRouterOutputs<AppRouter>["claimLetters"]["queue"];
type Letter = Queue["sent"][number];

/**
 * The letters that carry a code (FEATURE_CLAIM_BY_POST): one file to print per day, then what
 * became of each envelope. The codes are in the file only, never here.
 */
export function AdminLetters() {
	const t = useTranslations("ClaimLetter.admin");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const queue = useQuery(trpc.claimLetters.queue.queryOptions());
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: trpc.claimLetters.queue.queryKey() });
	const markSent = useMutation(
		trpc.claimLetters.markSent.mutationOptions({ onSettled: () => void refresh() }),
	);
	const stop = useMutation(
		trpc.claimLetters.stop.mutationOptions({ onSettled: () => void refresh() }),
	);
	const pending = markSent.isPending || stop.isPending;
	const date = (value: Date) => format.dateTime(new Date(value), { dateStyle: "medium" });
	const civilDay = (day: string) =>
		format.dateTime(new Date(`${day}T12:00:00Z`), { timeZone: "UTC", dateStyle: "long" });

	const table = (heading: string, letters: Letter[], actions: (letter: Letter) => ReactNode) => (
		<DataTable aria-labelledby={heading} stacked>
			<DataTableHeader>
				<DataTableHeaderCell>{t("columns.address")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("columns.claimant")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("columns.state")}</DataTableHeaderCell>
				<DataTableHeaderCell>
					<span className="sr-only">{t("columns.actions")}</span>
				</DataTableHeaderCell>
			</DataTableHeader>
			<DataTableBody>
				{letters.map((letter) => (
					<DataTableRow key={letter.id}>
						<DataTableCell>
							<span className="font-semibold">{letter.recipient}</span>
							{letter.lines.map((line) => (
								<span key={line} className="block text-meta text-ink">
									{line}
								</span>
							))}
							<span className="block text-meta text-ink-muted tabular">
								{t("reference", { reference: letter.reference })}
							</span>
						</DataTableCell>
						<DataTableCell label={t("columns.claimant")}>{letter.claimant}</DataTableCell>
						<DataTableCell label={t("columns.state")} className="text-meta">
							{letter.sentAt
								? t("state.sent", { date: date(letter.sentAt) })
								: letter.printedAt
									? t("state.printed", { date: date(letter.printedAt) })
									: t("state.waiting")}
							{letter.sentAt && letter.expiresAt ? (
								<span className="block text-ink-muted">
									{t("state.until", { date: date(letter.expiresAt) })}
								</span>
							) : null}
						</DataTableCell>
						<DataTableCell align="end">
							{letter.own ? (
								<span className="text-meta text-ink-muted">{t("own")}</span>
							) : (
								<div className="flex flex-wrap justify-end gap-2">{actions(letter)}</div>
							)}
						</DataTableCell>
					</DataTableRow>
				))}
			</DataTableBody>
		</DataTable>
	);
	/** The same words on every row: whose letter it is, for a screen reader. */
	const named = (label: string, letter: Letter) => (
		<>
			{label}
			<span className="sr-only">
				{" "}
				({letter.recipient}, {letter.reference})
			</span>
		</>
	);

	const days = queue.data?.days ?? [];
	const sent = queue.data?.sent ?? [];
	return (
		<div className="flex flex-col gap-12">
			{queue.isError || markSent.isError || stop.isError ? (
				<Notice tone="error" title={t("failed")} />
			) : null}
			<ol className="flex max-w-[65ch] list-decimal flex-col gap-2 ps-5 text-body text-ink">
				<li>{t("steps.print")}</li>
				<li>{t("steps.post")}</li>
				<li>{t("steps.returned")}</li>
			</ol>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("auditNote")}</p>

			{queue.data && days.length === 0 ? (
				<EmptyState title={t("empty.title")} description={t("empty.body")} />
			) : null}
			{days.map(({ day, letters }) => {
				const heading = `letters-${day}`;
				const printable = letters.filter((letter) => !letter.own);
				const printed = printable.filter((letter) => letter.printedAt !== null);
				return (
					<section key={day} aria-labelledby={heading} className="flex flex-col gap-5">
						<h2 id={heading} className="type-title text-ink">
							{t("dayHeading", { day: civilDay(day), count: letters.length })}
						</h2>
						{printable.length > 0 ? (
							<div className="flex flex-wrap items-center gap-3">
								<a
									href={`/api/admin/claim-letters/${day}`}
									download
									className={buttonClass(printed.length === printable.length ? "ink" : "stamp")}
									// The file marks its letters as printed: the buttons that follow appear. A
									// download says nothing when it is done: looked at again if it was slow.
									onClick={() => {
										for (const delay of [2_000, 6_000, 15_000]) {
											window.setTimeout(() => void refresh(), delay);
										}
									}}
								>
									{t("print", { count: printable.length })}
								</a>
								{printed.length > 0 ? (
									<Button
										intent="stamp"
										isDisabled={pending}
										onPress={() => markSent.mutate({ ids: printed.map((letter) => letter.id) })}
									>
										{t("markAllSent", { count: printed.length })}
									</Button>
								) : null}
							</div>
						) : null}
						{table(heading, letters, (letter) => (
							<>
								{letter.printedAt ? (
									<Button
										intent="ink"
										isDisabled={pending}
										onPress={() => markSent.mutate({ ids: [letter.id] })}
									>
										{named(t("markSent"), letter)}
									</Button>
								) : null}
								<Button
									intent="quiet"
									isDisabled={pending}
									onPress={() => stop.mutate({ id: letter.id, outcome: "cancelled" })}
								>
									{named(t("cancel"), letter)}
								</Button>
							</>
						))}
					</section>
				);
			})}

			{sent.length > 0 ? (
				<section aria-labelledby="letters-sent" className="flex flex-col gap-5">
					<h2 id="letters-sent" className="type-title text-ink">
						{t("sentHeading", { count: sent.length })}
					</h2>
					{table("letters-sent", sent, (letter) => (
						<>
							<Button
								intent="ink"
								isDisabled={pending}
								onPress={() => stop.mutate({ id: letter.id, outcome: "returned" })}
							>
								{named(t("markReturned"), letter)}
							</Button>
							<Button
								intent="quiet"
								isDisabled={pending}
								onPress={() => stop.mutate({ id: letter.id, outcome: "cancelled" })}
							>
								{named(t("cancel"), letter)}
							</Button>
						</>
					))}
				</section>
			) : null}
		</div>
	);
}
