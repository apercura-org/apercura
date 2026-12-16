"use client";

import {
	Button,
	Checkbox,
	Form,
	Notice,
	Radio,
	RadioGroup,
	SkeletonText,
	Switch,
	TextField,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { AccountProvider } from "~/server/booking/calendar-sync/accounts/config";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode } from "../agenda-shared";
import {
	AccountForm,
	type AccountReturn,
	ConnectAgain,
	isAccountProvider,
} from "./calendar-account-settings";
import type { CalendarEditorProps } from "./settings-shared";
import { useSyncError } from "./use-sync-error";

type Sync = inferRouterOutputs<AppRouter>["calendarSync"];
type LinkStatus = NonNullable<Sync["status"]>;
type RemoteCalendar = Sync["remoteCalendars"][number];
type Result = { tone: "success" | "error"; text: string } | null;

/**
 * The practitioner's own calendar behind a place's one: link it, see how its last reading went,
 * choose what is read and written, remove it. Its address and password only ever go to the server.
 */
export function CalendarSyncSettings({
	organizationId,
	calendar,
	onChanged,
	providers,
	accountReturn,
}: CalendarEditorProps & {
	/** Accounts this server can connect to, next to the two kinds that need nothing. */
	providers: readonly AccountProvider[];
	/** Set when the page is opened by the return from one of them. */
	accountReturn: AccountReturn | null;
}) {
	const t = useTranslations("Agenda.settings.sync");
	const tAccount = useTranslations("Agenda.settings.syncAccount");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const outcome =
		accountReturn && [null, calendar.id].includes(accountReturn.calendarId)
			? accountReturn.outcome
			: null;
	const [result, setResult] = useState<Result>(
		outcome && {
			tone: outcome === "linked" || outcome === "read_only" ? "success" : "error",
			text: tAccount(`outcomes.${outcome}`),
		},
	);
	// Said once: not again when the page is reloaded or shared.
	useEffect(() => {
		const url = new URL(window.location.href);
		if (!url.searchParams.has("account")) return;
		url.searchParams.delete("account");
		url.searchParams.delete("calendar");
		window.history.replaceState(null, "", url);
	}, []);
	const target = { organizationId, calendarId: calendar.id };
	const status = useQuery(trpc.calendarSync.status.queryOptions(target));
	const changed = async (next: Result) => {
		setResult(next);
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: trpc.calendarSync.pathKey() }),
			onChanged(),
		]);
	};

	return (
		<div className="flex flex-col gap-5">
			<ul className="flex max-w-[65ch] list-disc flex-col gap-1 ps-5 text-body text-ink">
				<li>{t("read")}</li>
				<li>{t("kept")}</li>
				<li>{t("sent")}</li>
			</ul>
			{status.isPending ? (
				<SkeletonText lines={2} label={t("heading")} />
			) : status.isError ? (
				<Notice tone="error">{tCommon("loadFailed")}</Notice>
			) : status.data ? (
				<LinkedCalendar target={target} link={status.data} onResult={changed} />
			) : (
				<LinkForm
					target={target}
					providers={providers}
					onLinked={() => changed({ tone: "success", text: t("linked") })}
				/>
			)}
			<ActionStatus result={result} />
		</div>
	);
}

export interface CalendarTarget {
	organizationId: string;
	calendarId: string;
}

function LinkForm({
	target,
	providers,
	onLinked,
}: {
	target: CalendarTarget;
	providers: readonly AccountProvider[];
	onLinked: () => Promise<void>;
}) {
	const t = useTranslations("Agenda.settings.sync");
	const tAccount = useTranslations("Agenda.settings.syncAccount");
	const trpc = useTRPC();
	const messageOf = useSyncError();
	const [kind, setKind] = useState("ics");
	const [address, setAddress] = useState("");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [submitted, setSubmitted] = useState(false);
	/** The account's calendars are on another server, which the practitioner must agree to. */
	const [elsewhere, setElsewhere] = useState<string | null>(null);
	const [problem, setProblem] = useState<{ field: "address" | "password"; text: string } | null>(
		null,
	);
	const addressField = useRef<HTMLInputElement>(null);
	const passwordField = useRef<HTMLInputElement>(null);
	const ics = useMutation(trpc.calendarSync.linkIcs.mutationOptions());
	const caldav = useMutation(trpc.calendarSync.linkCaldav.mutationOptions());

	// The error is read out with the field it is about.
	useEffect(() => {
		if (problem) (problem.field === "address" ? addressField : passwordField).current?.focus();
	}, [problem]);

	const reset = () => {
		setProblem(null);
		setElsewhere(null);
	};
	const onError = (error: unknown) =>
		setProblem({
			field: kind === "caldav" && errorCode(error) === "SYNC_AUTH_FAILED" ? "password" : "address",
			text: messageOf(error),
		});
	const linkAccount = (server: string) => {
		reset();
		caldav.mutate(
			{ ...target, server, username: username.trim(), password },
			{
				onSuccess: (answer) =>
					answer.status === "linked" ? void onLinked() : setElsewhere(answer.address),
				onError,
			},
		);
	};
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		reset();
		if (kind === "caldav") {
			if (address.trim() && username.trim() && password) linkAccount(address);
		} else if (address.trim()) {
			ics.mutate({ ...target, address }, { onSuccess: () => void onLinked(), onError });
		}
	};
	const missing = (value: string) => submitted && !value.trim();
	const problemOf = (field: "address" | "password", value: string) =>
		missing(value) ? t("required") : problem?.field === field ? problem.text : undefined;
	const addressProblem = problemOf("address", address);
	const passwordProblem = problemOf("password", password);

	// The choice stays in place whatever follows it, so that the keyboard does not lose it.
	return (
		<div className="flex flex-col gap-5">
			<RadioGroup
				label={t("kind")}
				value={kind}
				onChange={(value) => {
					setKind(value);
					setSubmitted(false);
					reset();
				}}
			>
				{[
					...providers.map((provider) => (
						<Radio key={provider} value={provider}>
							{tAccount(`kinds.${provider}`)}
						</Radio>
					)),
					<Radio key="ics" value="ics">
						{t("kindIcs")}
					</Radio>,
					<Radio key="caldav" value="caldav">
						{t("kindCaldav")}
					</Radio>,
				]}
			</RadioGroup>
			{isAccountProvider(kind) ? (
				<AccountForm key={kind} target={target} provider={kind} />
			) : (
				<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
					<TextField
						ref={addressField}
						label={kind === "ics" ? t("address") : t("server")}
						description={kind === "ics" ? t("addressHint") : t("serverHint")}
						value={address}
						onChange={setAddress}
						inputMode="url"
						autoComplete="off"
						maxLength={2000}
						isRequired
						isInvalid={addressProblem !== undefined}
						errorMessage={addressProblem}
					/>
					{kind === "caldav" ? (
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField
								label={t("username")}
								value={username}
								onChange={setUsername}
								autoComplete="off"
								maxLength={320}
								isRequired
								isInvalid={missing(username)}
								errorMessage={t("required")}
							/>
							<TextField
								ref={passwordField}
								label={t("password")}
								description={t("passwordHint")}
								type="password"
								value={password}
								onChange={setPassword}
								autoComplete="new-password"
								maxLength={500}
								isRequired
								isInvalid={passwordProblem !== undefined}
								errorMessage={passwordProblem}
							/>
						</div>
					) : null}
					{elsewhere ? (
						<Notice tone="info">
							<p className="pb-2 [overflow-wrap:anywhere]">
								{t("elsewhere", { address: elsewhere })}
							</p>
							<Button
								intent="ink"
								isPending={caldav.isPending}
								onPress={() => {
									setAddress(elsewhere);
									linkAccount(elsewhere);
								}}
							>
								{t("useElsewhere")}
							</Button>
						</Notice>
					) : null}
					<div>
						<Button type="submit" intent="ink" isPending={ics.isPending || caldav.isPending}>
							{t("link")}
						</Button>
					</div>
				</Form>
			)}
		</div>
	);
}

/** A linked calendar: how its last reading went, then what can be done with it. */
function LinkedCalendar({
	target,
	link,
	onResult,
}: {
	target: CalendarTarget;
	link: LinkStatus;
	onResult: (result: Result) => Promise<void>;
}) {
	const t = useTranslations("Agenda.settings.sync");
	const tAccount = useTranslations("Agenda.settings.syncAccount");
	const trpc = useTRPC();
	const format = useFormatter();
	const account = isAccountProvider(link.provider) ? link.provider : null;
	const messageOf = useSyncError({ account: account !== null });
	const over = link.failure?.code === "SYNC_RECONNECT";
	const refresh = useMutation(trpc.calendarSync.refresh.mutationOptions());
	const remove = useMutation(trpc.calendarSync.unlink.mutationOptions());
	const [choosing, setChoosing] = useState(link.calendarsRead === 0 && !over);
	const dateTime = (date: Date) => format.dateTime(date, { dateStyle: "long", timeStyle: "short" });
	const onError = (error: unknown) => void onResult({ tone: "error", text: messageOf(error) });

	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-col gap-1 text-body text-ink">
				<p>
					{account
						? tAccount(`linked.${account}`, { count: link.calendarsRead })
						: link.provider === "ics"
							? t("linkedIcs")
							: t("linkedCaldav", { count: link.calendarsRead })}
				</p>
				{link.lastSyncedAt ? (
					<p>{t("lastRead", { date: dateTime(link.lastSyncedAt), count: link.busyTimes })}</p>
				) : null}
			</div>
			{link.failure ? (
				<Notice tone="error" title={messageOf({ message: link.failure.code })}>
					{t("failing", { date: dateTime(link.failure.since) })}
				</Notice>
			) : null}
			{account && over ? (
				<ConnectAgain
					target={target}
					provider={account}
					withWriting={link.canWrite}
					label={tAccount("connectAgain")}
				/>
			) : null}
			{link.unreadEvents > 0 ? (
				<Notice tone="info">{t("unread", { count: link.unreadEvents })}</Notice>
			) : null}
			{link.writes.failed > 0 ? (
				<Notice tone="error">{t("notWritten", { count: link.writes.failed })}</Notice>
			) : null}
			{choosing ? (
				<CalendarChoice
					target={target}
					link={link}
					onSaved={() => {
						setChoosing(false);
						void onResult({ tone: "success", text: t("saved") });
					}}
				/>
			) : null}
			<div className="flex flex-wrap gap-3">
				{over ? null : (
					<Button
						intent="ink"
						isPending={refresh.isPending}
						onPress={() =>
							refresh.mutate(target, {
								onSuccess: ({ failed }) =>
									void onResult(
										failed
											? { tone: "error", text: t("notRefreshed") }
											: { tone: "success", text: t("refreshed") },
									),
								onError,
							})
						}
					>
						{t("refresh")}
					</Button>
				)}
				{link.provider !== "ics" && !choosing && !over ? (
					<Button intent="ink" onPress={() => setChoosing(true)}>
						{t("choose")}
					</Button>
				) : null}
				<Button
					intent="ink"
					isPending={remove.isPending}
					onPress={() =>
						remove.mutate(target, {
							onSuccess: () =>
								void onResult({
									tone: "success",
									text: account ? tAccount(`removed.${account}`) : t("removed"),
								}),
							onError,
						})
					}
				>
					{t("remove")}
				</Button>
			</div>
			<p className="max-w-[65ch] text-meta text-ink-muted">
				{account ? tAccount(`removeHint.${account}`) : t("removeHint")}
			</p>
		</div>
	);
}

interface ChoiceProps {
	target: CalendarTarget;
	link: LinkStatus;
	onSaved: () => void;
}

/** The calendars of the account, asked to its server now: their names are not kept. */
function CalendarChoice(props: ChoiceProps) {
	const t = useTranslations("Agenda.settings.sync");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const messageOf = useSyncError({ account: isAccountProvider(props.link.provider) });
	const calendars = useQuery(
		trpc.calendarSync.remoteCalendars.queryOptions(props.target, {
			retry: false,
			staleTime: Number.POSITIVE_INFINITY,
		}),
	);
	if (calendars.isPending) return <SkeletonText lines={3} label={t("reading")} />;
	if (calendars.isError) {
		return (
			<Notice tone="error">
				{messageOf(calendars.error)}{" "}
				<Button intent="quiet" onPress={() => void calendars.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	return <ChoiceForm {...props} calendars={calendars.data} />;
}

/** Value of the radio that writes to no calendar. */
const NOWHERE = "none";

function ChoiceForm({
	target,
	link,
	onSaved,
	calendars,
}: ChoiceProps & { calendars: readonly RemoteCalendar[] }) {
	const t = useTranslations("Agenda.settings.sync");
	const tAccount = useTranslations("Agenda.settings.syncAccount");
	const trpc = useTRPC();
	const account = isAccountProvider(link.provider) ? link.provider : null;
	const messageOf = useSyncError({ account: account !== null });
	const legend = useId();
	const [read, setRead] = useState(
		() => new Set(calendars.filter((item) => item.read).map((item) => item.id)),
	);
	const [writeTo, setWriteTo] = useState(
		() => calendars.find((item) => item.written)?.id ?? NOWHERE,
	);
	const [withReason, setWithReason] = useState(link.writes.withReason);
	const choose = useMutation(trpc.calendarSync.choose.mutationOptions());

	const readable = calendars.filter((item) => item.readable);
	const writable = calendars.filter((item) => item.writable);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		choose.mutate(
			{
				...target,
				read: [...read],
				writeTo: writeTo === NOWHERE ? null : writeTo,
				withReason,
			},
			{ onSuccess: onSaved },
		);
	};

	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
			<fieldset aria-labelledby={legend} className="flex flex-col gap-1">
				<legend id={legend} className="pb-1 font-semibold text-body text-ink">
					{t("toRead")}
				</legend>
				{readable.map((item) => (
					<Checkbox
						key={item.id}
						isSelected={read.has(item.id)}
						onChange={(selected) =>
							setRead((current) => {
								const next = new Set(current);
								if (selected) next.add(item.id);
								else next.delete(item.id);
								return next;
							})
						}
					>
						{item.name}
					</Checkbox>
				))}
			</fieldset>
			{account && !link.canWrite ? (
				<div className="flex flex-col gap-3">
					<p className="max-w-[65ch] text-body text-ink">
						{tAccount("notAllowed")} {tAccount(`writes.${account}`)}
					</p>
					<ConnectAgain
						target={target}
						provider={account}
						withWriting
						label={tAccount(`allowWriting.${account}`)}
					/>
				</div>
			) : (
				<RadioGroup
					label={t("toWrite")}
					description={account ? tAccount("toWriteHint") : t("toWriteHint")}
					value={writeTo}
					onChange={setWriteTo}
				>
					{[
						<Radio key={NOWHERE} value={NOWHERE}>
							{t("writeNowhere")}
						</Radio>,
						...writable.map((item) => (
							<Radio key={item.id} value={item.id}>
								{item.name}
							</Radio>
						)),
					]}
				</RadioGroup>
			)}
			{writeTo === NOWHERE ? null : (
				<div className="flex flex-col gap-1">
					<Switch isSelected={withReason} onChange={setWithReason}>
						{t("withReason")}
					</Switch>
					<p className="max-w-[65ch] ps-12 text-meta text-ink-muted">{t("withReasonHint")}</p>
				</div>
			)}
			{choose.isError ? <Notice tone="error">{messageOf(choose.error)}</Notice> : null}
			<div>
				<Button type="submit" intent="ink" isPending={choose.isPending}>
					{t("save")}
				</Button>
			</div>
		</Form>
	);
}
