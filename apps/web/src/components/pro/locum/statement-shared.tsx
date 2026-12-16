"use client";

import type { StatementStatus } from "@apercura/core/locum";
import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import { Badge, Notice } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import type { Locale } from "~/i18n/locales";
import { retrocessionFormat } from "~/lib/retrocession-format";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode } from "../agenda/agenda-shared";
import { type Result, useSettledAlerts } from "./locum-shared";

/** The same procedures exist for each side: the locum's are typed here, the practice's alike. */
type Inputs = inferRouterInputs<AppRouter>["locum"]["statements"]["mine"];
type Outputs = inferRouterOutputs<AppRouter>["locum"]["statements"]["mine"];
export type EngagementStatements = Outputs["ofEngagement"];
export type StatementDetail = Outputs["get"];
export type StatementYearData = Outputs["year"];
export type BillingDetails = NonNullable<Outputs["billing"]>;

/**
 * The statement procedures of the side the person is on: the practice they are a member of, or
 * the locum's own without one.
 */
export function useStatementApi(organizationId: string | null) {
	const { locum } = useTRPCClient();
	return useMemo(() => {
		const { mine, practice } = locum.statements;
		if (organizationId === null) {
			return {
				ofEngagement: (input: Inputs["ofEngagement"]) => mine.ofEngagement.query(input),
				get: (input: Inputs["get"]) => mine.get.query(input),
				read: (input: Inputs["read"]) => mine.read.mutate(input),
				billing: () => mine.billing.query(),
				feeNoteForm: (input: Inputs["feeNoteForm"]) => mine.feeNoteForm.query(input),
				setCollector: (input: Inputs["setCollector"]) => mine.setCollector.mutate(input),
				create: (input: Inputs["create"]) => mine.create.mutate(input),
				correct: (input: Inputs["correct"]) => mine.correct.mutate(input),
				save: (input: Inputs["save"]) => mine.save.mutate(input),
				discard: (input: Inputs["discard"]) => mine.discard.mutate(input),
				send: (input: Inputs["send"]) => mine.send.mutate(input),
				revise: (input: Inputs["revise"]) => mine.revise.mutate(input),
				accept: (input: Inputs["accept"]) => mine.accept.mutate(input),
				contest: (input: Inputs["contest"]) => mine.contest.mutate(input),
				saveBilling: (input: Inputs["saveBilling"]) => mine.saveBilling.mutate(input),
				issueFeeNote: (input: Inputs["issueFeeNote"]) => mine.issueFeeNote.mutate(input),
				issueCreditNote: (input: Inputs["issueCreditNote"]) => mine.issueCreditNote.mutate(input),
				proposeWorkedDays: (input: Inputs["proposeWorkedDays"]) =>
					mine.proposeWorkedDays.mutate(input),
				confirmWorkedDays: (input: Inputs["confirmWorkedDays"]) =>
					mine.confirmWorkedDays.mutate(input),
			};
		}
		const org = { organizationId };
		return {
			ofEngagement: (input: Inputs["ofEngagement"]) =>
				practice.ofEngagement.query({ ...org, ...input }),
			get: (input: Inputs["get"]) => practice.get.query({ ...org, ...input }),
			read: (input: Inputs["read"]) => practice.read.mutate({ ...org, ...input }),
			billing: () => practice.billing.query(org),
			feeNoteForm: (input: Inputs["feeNoteForm"]) =>
				practice.feeNoteForm.query({ ...org, ...input }),
			setCollector: (input: Inputs["setCollector"]) =>
				practice.setCollector.mutate({ ...org, ...input }),
			create: (input: Inputs["create"]) => practice.create.mutate({ ...org, ...input }),
			correct: (input: Inputs["correct"]) => practice.correct.mutate({ ...org, ...input }),
			save: (input: Inputs["save"]) => practice.save.mutate({ ...org, ...input }),
			discard: (input: Inputs["discard"]) => practice.discard.mutate({ ...org, ...input }),
			send: (input: Inputs["send"]) => practice.send.mutate({ ...org, ...input }),
			revise: (input: Inputs["revise"]) => practice.revise.mutate({ ...org, ...input }),
			accept: (input: Inputs["accept"]) => practice.accept.mutate({ ...org, ...input }),
			contest: (input: Inputs["contest"]) => practice.contest.mutate({ ...org, ...input }),
			saveBilling: (input: Inputs["saveBilling"]) =>
				practice.saveBilling.mutate({ ...org, ...input }),
			issueFeeNote: (input: Inputs["issueFeeNote"]) =>
				practice.issueFeeNote.mutate({ ...org, ...input }),
			issueCreditNote: (input: Inputs["issueCreditNote"]) =>
				practice.issueCreditNote.mutate({ ...org, ...input }),
			proposeWorkedDays: (input: Inputs["proposeWorkedDays"]) =>
				practice.proposeWorkedDays.mutate({ ...org, ...input }),
			confirmWorkedDays: (input: Inputs["confirmWorkedDays"]) =>
				practice.confirmWorkedDays.mutate({ ...org, ...input }),
		};
	}, [locum, organizationId]);
}

/** A query key under the replacements' own, so that their refresh reaches the statements. */
export function useStatementKey() {
	const trpc = useTRPC();
	return (...parts: readonly (string | null)[]) => [
		...trpc.locum.pathKey(),
		"statements",
		...parts,
	];
}

/** Settles the person's alerts about the statement, each time what they have on screen moves. */
export function useStatementRead(
	{ id, revision, status, feeNote }: StatementDetail,
	organizationId: string | null,
) {
	const api = useStatementApi(organizationId);
	// Nobody is told of a draft.
	const shown =
		status === "draft"
			? null
			: `${id}:${revision}:${feeNote.issued?.id ?? ""}:${feeNote.others.at(-1)?.id ?? ""}`;
	useSettledAlerts(shown, () => api.read({ statementId: id, revision }));
}

/** Refusals that have a sentence of their own on these pages. */
const KNOWN_ERRORS = [
	"NOT_FOUND",
	"STALE_REVISION",
	"TRANSITION_REFUSED",
	"COLLECTOR_REQUIRED",
	"NOT_COLLECTOR",
	"COLLECTOR_LOCKED",
	"PERIOD_TAKEN",
	"PERIOD_NOT_STARTED",
	"PERIOD_NOT_OVER",
	"FUTURE_DAY",
	"NO_DAYS",
	"TERMS_REQUIRED",
	"ENGAGEMENT_CANCELLED",
	"OTHER_SIDE_LEFT",
	"NOT_ELIGIBLE",
	"NOTHING_DUE",
] as const;

/** Those of a cancelled replacement's days and of the credit notes. */
const CORRECTION_ERRORS = [
	"WORKED_DAYS_REQUIRED",
	"DAY_SETTLED",
	"UNKNOWN_DAY",
	"CREDIT_NOTE_FIRST",
	"NOTHING_TO_CREDIT",
	"BILLING_REQUIRED",
] as const;

/**
 * One action at a time: its outcome for `<ActionStatus>`, then a refresh of what the replacement
 * pages show, refused or not (a refusal often means that something changed meanwhile). An action
 * that ends the page itself is `leaving`: the next page reads again, this one must not.
 */
export function useStatementAction() {
	const t = useTranslations("Locum.statements.errors");
	const tCorrections = useTranslations("Locum.corrections.errors");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result>(null);
	const { mutateAsync, isPending } = useMutation({
		mutationFn: (action: () => Promise<unknown>) => action(),
	});
	const refresh = (refetchType: "active" | "none" = "active") =>
		queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey(), refetchType });
	const run = async <T,>(
		action: () => Promise<T>,
		{ done, leaving = false }: { done?: string; leaving?: boolean } = {},
	): Promise<T | null> => {
		setResult(null);
		try {
			const value = (await mutateAsync(action)) as T;
			await refresh(leaving ? "none" : "active");
			if (done) setResult({ tone: "success", text: done });
			return value;
		} catch (error) {
			const refused = errorCode(error);
			const code = KNOWN_ERRORS.find((known) => known === refused);
			const correction = CORRECTION_ERRORS.find((known) => known === refused);
			setResult({
				tone: "error",
				text: code ? t(code) : correction ? tCorrections(correction) : tCommon("failed"),
			});
			void refresh();
			return null;
		}
	};
	return { run, isPending, status: <ActionStatus result={result} /> };
}

/** Amounts and shares in the page's language. */
export function useAmounts() {
	return retrocessionFormat(useLocale() as Locale);
}

/**
 * A typed decimal in hundredths: "1 234,5" and "1234.50" are 123450. Null when the field is
 * empty, NaN when it is not a number with two decimals at most. No floating point.
 */
export function hundredths(text: string): number | null {
	const value = text.replace(/[\s€%]/g, "");
	if (value === "") return null;
	const [, units, rest = ""] = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value) ?? [];
	return units === undefined ? Number.NaN : Number(units) * 100 + Number(rest.padEnd(2, "0"));
}

/** The other way round, for a field: "1234,5" or "1234.5" as the page's language writes it. */
export function useDecimalText() {
	const locale = useLocale() as Locale;
	return (value: number | null) =>
		value === null
			? ""
			: new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 2 }).format(
					value / 100,
				);
}

/** A share typed in percent: basis points are its hundredths too. */
export const isShare = (bps: number | null) =>
	bps === null || (!Number.isNaN(bps) && bps <= FULL_SHARE_BPS);

export function StatementBadge({ status }: { status: StatementStatus }) {
	const t = useTranslations("Locum.statements.status");
	return <Badge tone={status === "sent" ? "stamp" : "ink"}>{t(status)}</Badge>;
}

/** The address of a document, on the side the person is on. */
export function documentHref(
	path:
		| `statements/${string}`
		| `fee-notes/${string}`
		| `credit-notes/${string}`
		| "statements-export"
		| "billing-export",
	organizationId: string | null,
	query: Record<string, string> = {},
) {
	const search = new URLSearchParams({
		...(organizationId ? { organizationId } : {}),
		...query,
	}).toString();
	return `/api/pro/locum/${path}${search ? `?${search}` : ""}`;
}

/** "No patient data", next to every text one can type here. */
export function NoPatientData() {
	const t = useTranslations("Locum.statements");
	return <Notice role="none">{t("noPatientData")}</Notice>;
}
