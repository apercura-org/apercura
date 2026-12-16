"use client";

import { type ContractProfession, isConcluded, isStudent } from "@apercura/core/locum/contract";
import { Badge, Button, ChevronDownIcon, Dialog, Notice } from "@apercura/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { TextBox, Tick } from "~/components/locum-contract/fields";
import { useProblemText } from "~/components/locum-contract/terms-fields";
import { textProblem } from "~/components/locum-contract/terms-values";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { CONTRACT_FIELDS } from "~/lib/locum-contract-fields";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, errorCode } from "../agenda/agenda-shared";
import { CouncilSection } from "./contract-council";
import { ContractDraftForm, type Details, DetailsFields, detailsReady } from "./contract-draft";
import {
	type Act,
	type Contract,
	type ContractApi,
	type Contracts,
	contractUrl,
	useContractApi,
} from "./contract-shared";
import { type Factors, SignContract } from "./contract-sign";
import { DayList } from "./day-list";
import { type Result, useSettledAlerts } from "./locum-shared";
import { useFocusInvalid } from "./use-focus-invalid";

/** Refusals that have their own sentence here. */
const KNOWN_ERRORS = [
	"STALE_REVISION",
	"TRANSITION_REFUSED",
	"ENGAGEMENT_CANCELLED",
	"CONTRACT_INCOMPLETE",
	"CONTRACT_OUTDATED",
	"NOT_THE_SIGNER",
	"LICENCE_ENDS",
	"SIGNER_NAME",
	"PRACTICE_NOT_ELIGIBLE",
] as const;

/** The contracts of a replacement, read by either side: what to do next, then what was done. */
export function ContractView({
	initial,
	organizationId,
	canEngage,
	factors,
}: {
	initial: Contracts;
	/** Set on the practice's side. */
	organizationId: string | null;
	/** False for an assistant, who only prepares drafts. */
	canEngage: boolean;
	factors: Factors;
}) {
	const t = useTranslations("LocumContract.view");
	const tWorked = useTranslations("Locum.corrections.workedDays");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const api = useContractApi(organizationId);
	const status = useRef<HTMLDivElement>(null);
	const [result, setResult] = useState<Result>(null);
	const [pending, setPending] = useState(false);
	/** One more each time the form must start again from what is stored now. */
	const [reloads, setReloads] = useState(0);
	const [amending, setAmending] = useState(false);
	/** The tick just changed, shown until what is stored has been read again. */
	const [keeping, setKeeping] = useState<boolean | null>(null);
	const { engagementId } = initial;
	const locumQuery = useQuery({
		...trpc.locum.contracts.mine.ofEngagement.queryOptions({ engagementId }),
		initialData: initial,
		enabled: organizationId === null,
	});
	const practiceQuery = useQuery({
		...trpc.locum.contracts.practice.ofEngagement.queryOptions({
			organizationId: organizationId ?? "",
			engagementId,
		}),
		initialData: initial,
		enabled: organizationId !== null,
	});
	const data = organizationId === null ? locumQuery.data : practiceQuery.data;
	const seenAt = Math.max(0, ...data.contracts.map((contract) => contract.seenAt));
	useSettledAlerts(String(seenAt), () => api.read({ engagementId, seenAt }));
	const profession = data.profession as ContractProfession;
	const [current, ...earlier] = data.contracts;
	const cancelled = data.status === "cancelled";
	const concluded = data.contracts.some((contract) => isConcluded(contract.status));

	// What was pressed is often gone once it is done: the focus goes to what happened.
	useEffect(() => {
		if (result) status.current?.focus();
	}, [result]);

	const act: Act = async (action, done) => {
		setPending(true);
		setResult(null);
		const refused = await action().then(
			() => null,
			(error: unknown) => errorCode(error) ?? "",
		);
		await queryClient.invalidateQueries({ queryKey: trpc.locum.contracts.pathKey() });
		setPending(false);
		// The signature asks for the second factor in place, then tries again.
		if (refused === "MFA_STALE") return refused;
		const known = KNOWN_ERRORS.find((code) => code === refused);
		setResult(
			refused === null
				? { tone: "success", text: done }
				: { tone: "error", text: known ? t(`errors.${known}`) : tCommon("failed") },
		);
		if (refused === "STALE_REVISION") setReloads((count) => count + 1);
		if (refused === null) setAmending(false);
		return refused;
	};
	const longDate = (iso: string) => {
		const parsed = parseIsoDate(iso);
		return parsed ? format.dateTime(noonOf(parsed), { timeZone: "UTC", dateStyle: "long" }) : iso;
	};
	const moment = (at: Date) =>
		format.dateTime(at, { timeZone: data.timeZone, dateStyle: "long", timeStyle: "short" });
	const shared = { data, profession, organizationId, longDate, moment, api, act, pending };
	const practice = api.practice;
	const drafting =
		practice && !cancelled
			? current?.status === "draft"
				? { draft: current, start: current.content }
				: !current || current.status === "void"
					? // Started again from the one given up, or from what was agreed on.
						{ draft: null, start: current?.content }
					: amending && isConcluded(current.status)
						? { draft: null, start: current.content }
						: null
			: null;

	return (
		<div className="flex flex-col gap-14">
			{/* Takes no room while there is nothing to say: the negative margin cancels one gap. */}
			<div ref={status} tabIndex={-1} className={result ? "outline-none" : "-mb-14 outline-none"}>
				<ActionStatus result={result} className="min-h-0" />
			</div>
			{cancelled ? <Notice role="none">{t("cancelled")}</Notice> : null}
			{data.workedDays ? (
				<section aria-labelledby="contract-worked-days" className="flex flex-col gap-2">
					<h2 id="contract-worked-days" className="type-title text-ink">
						{tWorked("heading")}
					</h2>
					<p className="text-body text-ink">{tWorked("agreed")}</p>
					<DayList days={data.workedDays} />
				</section>
			) : null}
			{!current && !practice ? <p className="text-body text-ink">{t("nothingYet")}</p> : null}
			{current ? (
				<ContractRecord key={current.id} contract={current} canAct={canEngage} {...shared}>
					{canEngage && !cancelled ? (
						<NextSteps
							contract={current}
							factors={factors}
							onAmend={amending ? null : () => setAmending(true)}
							{...shared}
						/>
					) : null}
				</ContractRecord>
			) : null}
			{practice && drafting ? (
				<section aria-labelledby="contract-draft" className="flex flex-col gap-6">
					<h2 id="contract-draft" className="type-title text-ink">
						{t(drafting.draft?.amends || amending ? "draft.amendHeading" : "draft.heading")}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">{t("draft.lead")}</p>
					<ContractDraftForm
						key={`${drafting.draft?.id ?? "new"}:${drafting.draft?.version ?? 0}:${reloads}`}
						data={data}
						profession={profession}
						draft={drafting.draft}
						start={drafting.start}
						canPropose={canEngage}
						api={practice}
						act={act}
						pending={pending}
					/>
				</section>
			) : null}
			{earlier.map((contract) => (
				<ContractRecord key={contract.id} contract={contract} canAct={canEngage} {...shared} />
			))}
			{concluded ? (
				<section aria-labelledby="contract-keep" className="flex flex-col gap-4">
					<h2 id="contract-keep" className="type-title text-ink">
						{t("keep.heading")}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">
						{data.kept.mine || data.kept.other
							? t(data.kept.mine ? "keep.keptByYou" : "keep.keptByOther", {
									date: longDate(data.deletedAfter),
								})
							: t("keep.deleted", { date: longDate(data.deletedAfter) })}
					</p>
					{canEngage ? (
						<Tick
							label={t("keep.tick")}
							checked={keeping ?? data.kept.mine}
							onChange={async (keep) => {
								setKeeping(keep);
								await act(
									() => api.keep({ engagementId, keep }),
									t(keep ? "keep.kept" : "keep.released"),
								);
								setKeeping(null);
							}}
						/>
					) : null}
				</section>
			) : null}
		</div>
	);
}

interface Shared {
	contract: Contract;
	data: Contracts;
	profession: ContractProfession;
	organizationId: string | null;
	longDate: (date: string) => string;
	moment: (at: Date) => string;
	api: ContractApi;
	act: Act;
	pending: boolean;
}

/** One contract: its state, its document, who signed, what its council needs, and its history. */
function ContractRecord({
	children,
	canAct,
	...shared
}: Shared & { canAct: boolean; children?: ReactNode }) {
	const { contract, data, profession, organizationId, longDate, moment, api, act, pending } =
		shared;
	const t = useTranslations("LocumContract.view");
	const { status, reference, version, content } = contract;
	const heading = `contract-${contract.id}`;
	const link = "link inline-flex min-h-11 items-center font-semibold";
	const open = status === "proposed" || status === "partly_signed";
	return (
		<section aria-labelledby={heading} className="flex flex-col gap-8">
			<div className="flex flex-col gap-4">
				<h2 id={heading} className="type-title text-ink">
					{contract.amends
						? t("amendmentTitle", { reference, amended: contract.amends.reference })
						: t("contractTitle", { reference })}
				</h2>
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<Badge tone={isConcluded(status) ? "stamp" : "ink"}>
						{data.status === "cancelled" && isConcluded(status)
							? t("terminated")
							: t(`status.${status}`)}
					</Badge>
					<p className="text-body text-ink">{t(`state.${data.side}.${status}`)}</p>
				</div>
				{contract.change ? (
					<Notice
						role="none"
						title={t(contract.change.by === data.side ? "changeByYou" : "changeByOther")}
					>
						<p className="break-words whitespace-pre-line">{contract.change.text}</p>
					</Notice>
				) : null}
				{contract.documentSha256 ? (
					<ul className="flex flex-col">
						<li>
							<a
								href={contractUrl(contract.id, organizationId)}
								target="_blank"
								rel="noopener"
								className={link}
							>
								{t(status === "signed" ? "readSigned" : "read", { version })}
							</a>
						</li>
						{status === "signed" ? (
							<li>
								<a
									href={contractUrl(contract.id, organizationId, true)}
									target="_blank"
									rel="noopener"
									className={link}
								>
									{t("readUnsigned")}
								</a>
							</li>
						) : null}
					</ul>
				) : null}
				{open || status === "signed" ? (
					<ul className="flex flex-col gap-1 text-body text-ink">
						{(["practice", "locum"] as const).map((side) => {
							const signature = contract.signatures.find((given) => given.side === side);
							return (
								<li key={side}>
									{signature
										? t("signedBy", {
												party: t(`party.${side}`),
												name: signature.name ?? "",
												date: moment(signature.at),
											})
										: t("notSigned", { party: t(`party.${side}`) })}
								</li>
							);
						})}
					</ul>
				) : null}
				{open && content ? <AgreedDifference content={content} agreed={data.agreed} /> : null}
			</div>
			{children}
			{contract.council ? (
				<CouncilSection
					contract={contract}
					council={contract.council}
					side={data.side}
					profession={profession}
					startsOn={data.startsOn}
					today={data.today}
					longDate={longDate}
					canAct={canAct}
					api={api}
					act={act}
					pending={pending}
				/>
			) : null}
			{contract.history.length > 0 ? (
				<details className="group">
					<summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-field font-semibold text-body text-ink [&::-webkit-details-marker]:hidden">
						<ChevronDownIcon className="size-5 group-open:rotate-180" />
						{t("history.heading")}
					</summary>
					<ol className="flex flex-col gap-1 pt-2 text-meta text-ink">
						{contract.history.map((event) => (
							<li key={`${event.kind}:${event.side}:${event.at.getTime()}`}>
								{t("history.line", {
									date: moment(event.at),
									party: t(`party.${event.side}`),
									event: t(`history.kind.${event.kind as "signed"}`, { version: event.version }),
								})}
							</li>
						))}
					</ol>
				</details>
			) : null}
		</section>
	);
}

/** Says it when the contract has other figures than the ones agreed on with the replacement. */
function AgreedDifference({
	content,
	agreed,
}: {
	content: NonNullable<Contract["content"]>;
	agreed: Contracts["agreed"];
}) {
	const t = useTranslations("LocumContract.view");
	const format = useFormatter();
	const { retrocessionPercent, dailyMinimumCents } = content.terms;
	const rate =
		agreed.retrocessionPercent !== null && agreed.retrocessionPercent !== retrocessionPercent;
	const minimum = agreed.dailyMinimumCents !== dailyMinimumCents;
	if (!rate && !minimum) return null;
	const percent = (value: number) =>
		format.number(value / 100, { style: "percent", maximumFractionDigits: 2 });
	const euros = (cents: number | null) =>
		cents === null ? t("none") : format.number(cents / 100, { style: "currency", currency: "EUR" });
	return (
		<Notice role="none" title={t("differs.title")}>
			{rate ? (
				<p>
					{t("differs.rate", {
						contract: percent(retrocessionPercent),
						agreed: percent(agreed.retrocessionPercent ?? 0),
					})}
				</p>
			) : null}
			{minimum ? (
				<p>
					{t("differs.minimum", {
						contract: euros(dailyMinimumCents),
						agreed: euros(agreed.dailyMinimumCents),
					})}
				</p>
			) : null}
		</Notice>
	);
}

/** What this side may do now with the latest contract. */
function NextSteps({
	contract,
	factors,
	onAmend,
	...shared
}: Shared & { factors: Factors; onAmend: (() => void) | null }) {
	const { data, profession, api, act, pending } = shared;
	const t = useTranslations("LocumContract.view");
	const { id: contractId, version, status, content } = contract;
	const { practice } = api;
	const reopen =
		practice && ((done: string) => act(() => practice.reopen({ contractId, version }), done));

	if (isConcluded(status)) {
		return (
			<div className="flex flex-wrap gap-3">
				{practice && contract.isLatest && onAmend ? (
					<Button intent="ink" onPress={onAmend}>
						{t("amend")}
					</Button>
				) : null}
				{status === "signed_on_paper" ? (
					<Confirm
						label={t("notOnPaper.label")}
						body={t("notOnPaper.body")}
						pending={pending}
						onConfirm={() =>
							reopen
								? reopen(t("notOnPaper.done"))
								: act(
										() =>
											api.requestChange({ contractId, version, request: t("notOnPaper.request") }),
										t("notOnPaper.done"),
									)
						}
					/>
				) : null}
			</div>
		);
	}
	if ((status !== "proposed" && status !== "partly_signed") || !content) {
		return practice && status === "draft" ? (
			<div>
				<Confirm
					label={t("abandon.label")}
					body={t("abandon.body")}
					pending={pending}
					onConfirm={() => act(() => practice.abandon({ contractId }), t("abandon.done"))}
				/>
			</div>
		) : null;
	}

	const signer = data.side === "practice" ? content.replaced : content.locum;
	const signed = contract.signatures.some(({ side }) => side === data.side);
	return (
		<>
			{practice ? null : (
				<LocumDetails key={version} contract={contract} details={content.locum} {...shared} />
			)}
			<section aria-labelledby="contract-sign" className="flex flex-col gap-5">
				<h3 id="contract-sign" className="type-subtitle text-ink">
					{t("sign.heading")}
				</h3>
				{signed ? (
					<p className="text-body text-ink">{t("sign.waiting")}</p>
				) : contract.incomplete ? (
					<p className="max-w-[65ch] text-body text-ink">
						{t(
							practice
								? isStudent(content.locum)
									? "sign.incompleteStudent"
									: "sign.incompletePractice"
								: "sign.incompleteLocum",
						)}
					</p>
				) : data.signatureRefusal === null ? (
					<SignContract
						key={contract.documentSha256}
						contract={contract}
						profession={profession}
						signerName={signer.name}
						factors={factors}
						api={api}
						act={act}
						pending={pending}
					/>
				) : (
					<p className="max-w-[65ch] text-body text-ink">
						{data.signatureRefusal === "LICENCE_ENDS"
							? t("errors.LICENCE_ENDS")
							: t("sign.notYou", { name: signer.name })}
					</p>
				)}
				<div className="flex max-w-[65ch] flex-col items-start gap-3">
					<p className="text-body text-ink">{t("onPaper.lead")}</p>
					<Confirm
						label={t("onPaper.label")}
						body={t("onPaper.body")}
						pending={pending}
						onConfirm={() =>
							act(() => api.signedOnPaper({ contractId, version }), t("onPaper.done"))
						}
					/>
				</div>
			</section>
			<section aria-labelledby="contract-change" className="flex flex-col gap-4">
				<h3 id="contract-change" className="type-subtitle text-ink">
					{t("change.heading")}
				</h3>
				<p className="max-w-[65ch] text-body text-ink">
					{t(practice ? "change.leadPractice" : "change.leadLocum")}
				</p>
				{practice && reopen ? (
					<div className="flex flex-wrap gap-3">
						<Confirm
							label={t("change.label")}
							body={t("change.body")}
							pending={pending}
							onConfirm={() => reopen(t("change.donePractice"))}
						/>
						<Confirm
							label={t("abandon.label")}
							body={t("abandon.body")}
							pending={pending}
							onConfirm={() => act(() => practice.abandon({ contractId }), t("abandon.done"))}
						/>
					</div>
				) : (
					<ChangeRequest
						pending={pending}
						onSend={(request) =>
							act(() => api.requestChange({ contractId, version, request }), t("change.doneLocum"))
						}
					/>
				)}
			</section>
		</>
	);
}

/** The locum's address and council, asked first when they are missing, then open to correct. */
function LocumDetails({
	contract,
	details,
	api,
	act,
	pending,
}: Shared & { details: NonNullable<Contract["content"]>["locum"] }) {
	const t = useTranslations("LocumContract.view.details");
	const { form, focusInvalid } = useFocusInvalid();
	const [values, setValues] = useState<Details>(details);
	const [submitted, setSubmitted] = useState(false);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!detailsReady(values)) return focusInvalid();
		void act(
			() =>
				api.complete({
					contractId: contract.id,
					version: contract.version,
					details: { address: values.address, council: values.council },
				}),
			t("done"),
		);
	};
	return (
		<section aria-labelledby="contract-details" className="flex flex-col gap-4">
			<h3 id="contract-details" className="type-subtitle text-ink">
				{t("heading")}
			</h3>
			<p className="max-w-[65ch] text-body text-ink">
				{t(contract.incomplete ? (isStudent(details) ? "missingStudent" : "missing") : "correct")}
			</p>
			<div ref={form}>
				<form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
					<DetailsFields
						values={values}
						onChange={setValues}
						submitted={submitted}
						student={isStudent(details)}
					/>
					<div>
						<Button
							intent={contract.incomplete ? "stamp" : "ink"}
							type="submit"
							isPending={pending}
						>
							{t("submit")}
						</Button>
					</div>
				</form>
			</div>
		</section>
	);
}

/** What the locum wants changed, in their words: the practice reads it above its draft. */
function ChangeRequest({
	onSend,
	pending,
}: {
	onSend: (request: string) => Promise<unknown>;
	pending: boolean;
}) {
	const t = useTranslations("LocumContract.view.change");
	const problemText = useProblemText();
	const { form, focusInvalid } = useFocusInvalid();
	const [request, setRequest] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const problem = textProblem(request);
	return (
		<div ref={form}>
			<form
				noValidate
				className="flex flex-col gap-4"
				onSubmit={(event) => {
					event.preventDefault();
					setSubmitted(true);
					if (problem) return focusInvalid();
					void onSend(request);
				}}
			>
				<TextBox
					id="contract-request"
					label={t("request")}
					hint={t("requestHint")}
					error={submitted ? problemText(problem) : undefined}
					multiline
					maxLength={CONTRACT_FIELDS.changeRequest}
					value={request}
					onChange={setRequest}
				/>
				<div>
					<Button intent="ink" type="submit" isPending={pending}>
						{t("send")}
					</Button>
				</div>
			</form>
		</div>
	);
}

/** An action asked once more, in a dialog that says what it changes. */
function Confirm({
	label,
	body,
	onConfirm,
	pending,
}: {
	label: string;
	body: string;
	onConfirm: () => Promise<unknown>;
	pending: boolean;
}) {
	const tCommon = useTranslations("Agenda.common");
	const [isOpen, setOpen] = useState(false);
	return (
		<>
			<Button intent="ink" isDisabled={pending} onPress={() => setOpen(true)}>
				{label}
			</Button>
			<Dialog title={label} closeLabel={tCommon("close")} isOpen={isOpen} onOpenChange={setOpen}>
				{({ close }) => (
					<div className="flex flex-col gap-5">
						<p className="text-body text-ink">{body}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent="ink"
								isPending={pending}
								onPress={() => {
									close();
									void onConfirm();
								}}
							>
								{label}
							</Button>
							<Button intent="quiet" onPress={close}>
								{tCommon("close")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</>
	);
}
