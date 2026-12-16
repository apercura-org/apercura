"use client";

import { Button, EmptyState, Notice, Sheet, SkeletonText } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import {
	type BookingResult,
	type BookingState,
	EMPTY_DETAILS,
	EMPTY_WAITLIST,
	type Step,
} from "./booking-state";
import { type BookingCalendar, type BookingType, homeCommune } from "./booking-types";
import { CodeStep } from "./code-step";
import { DetailsStep } from "./details-step";
import { DoneStep, TakenStep } from "./outcome-steps";
import type { BookingPreselection } from "./preselection";
import { ReasonStep } from "./reason-step";
import { SlotStep } from "./slot-step";
import { WaitlistCodeStep, WaitlistDoneStep, WaitlistStep } from "./waitlist-steps";

const initialState: BookingState = {
	step: "reason",
	calendarId: null,
	typeId: null,
	communeCode: null,
	slotMs: null,
	details: EMPTY_DETAILS,
	hold: null,
	result: null,
	alternatives: [],
	notice: null,
	waitlist: EMPTY_WAITLIST,
	waitlistRequest: null,
};

export interface BookingPanelProps {
	practitionerId: number;
	/** "Dr Exemple Martin". */
	practitionerName: string;
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	/** "or call 01 00 00 00 00", shown when no time is free. */
	callHint?: string | undefined;
	/**
	 * A booking link's calendar, reason and time (`preselection.ts`): kept only when the server
	 * lists them as open, active and free.
	 */
	preselect?: BookingPreselection | null | undefined;
}

/**
 * Booking without leaving the practitioner's page: reason → time → details → 6-digit code →
 * confirmation. A side sheet on desktop, a full-screen page on a phone. Its state survives
 * closing (a patient who closes it to look at the page finds their step again); a finished
 * booking starts over on the next opening.
 */
export function BookingPanel({
	practitionerId,
	practitionerName,
	isOpen,
	onOpenChange,
	callHint,
	preselect = null,
}: BookingPanelProps) {
	const t = useTranslations("booking.panel");
	const trpc = useTRPC();
	const client = useTRPCClient();
	const [state, setState] = useState<BookingState>(initialState);
	const update = (patch: Partial<BookingState>) =>
		setState((current) => ({ ...current, ...patch }));

	const options = useQuery({
		...trpc.booking.options.queryOptions({ practitionerId }),
		enabled: isOpen,
		staleTime: 60_000,
	});
	const calendars = options.data?.calendars ?? [];
	const calendar: BookingCalendar | undefined =
		calendars.find((item) => item.id === state.calendarId) ?? undefined;
	const type: BookingType | undefined = calendar?.types.find((item) => item.id === state.typeId);
	// A home visit always asks for the patient's commune first, so its reason step stays.
	const onlyChoice =
		calendars.length === 1 &&
		calendars[0]?.types.length === 1 &&
		calendars[0].types[0]?.location === "site"
			? calendars[0]
			: undefined;
	const commune = type ? homeCommune(type, state.communeCode) : null;

	// A booking link's calendar and reason, once, when the server lists them as open and active: a
	// reason at the practice goes straight to its times; a home visit still asks for the commune.
	// Its time is only offered to the slot grid, which selects it if it is free.
	const preselected = useRef(false);
	const [preselectSlotMs, setPreselectSlotMs] = useState<number | null>(null);
	useEffect(() => {
		if (preselected.current || !preselect || !options.data) return;
		preselected.current = true;
		const chosen = options.data.calendars.find((item) => item.id === preselect.calendarId);
		if (!chosen) return;
		const reason = chosen.types.find((item) => item.id === preselect.typeId);
		const atSite = reason?.location === "site";
		setState((current) =>
			current.step === "reason" && current.calendarId === null
				? {
						...current,
						calendarId: chosen.id,
						typeId: reason?.id ?? null,
						step: atSite ? "slot" : "reason",
					}
				: current,
		);
		// A home visit's time waits until its commune is chosen; another reason drops it (below).
		setPreselectSlotMs(reason ? preselect.slotMs : null);
	}, [preselect, options.data]);

	// One calendar with one reason: nothing to choose, start at the time.
	useEffect(() => {
		const only = onlyChoice?.types[0];
		if (onlyChoice && only && state.step === "reason" && state.calendarId === null) {
			setState((current) => ({
				...current,
				calendarId: onlyChoice.id,
				typeId: only.id,
				step: "slot",
			}));
		}
	}, [onlyChoice, state.step, state.calendarId]);

	// Each step announces itself: focus moves to its heading.
	const heading = useRef<HTMLHeadingElement>(null);
	const previousStep = useRef<Step | null>(null);
	useEffect(() => {
		if (!isOpen) {
			previousStep.current = null;
			return;
		}
		if (previousStep.current !== null && previousStep.current !== state.step) {
			// Each step starts from its top: the sheet scrolls back up, then its heading takes the
			// focus without scrolling again (a long grid or form must not leave the patient midway).
			const body = heading.current?.closest<HTMLElement>("[data-sheet-body]");
			body?.scrollTo({ top: 0 });
			heading.current?.focus({ preventScroll: true });
		}
		previousStep.current = state.step;
	}, [state.step, isOpen]);

	const steps: Step[] = onlyChoice
		? ["slot", "details", "code"]
		: ["reason", "slot", "details", "code"];
	const stepIndex = steps.indexOf(state.step === "taken" ? "slot" : state.step);
	const stepName: Record<Step, string> = {
		reason: t("steps.reason"),
		slot: t("steps.slot"),
		details: t("steps.details"),
		code: t("steps.code"),
		done: t("steps.done"),
		taken: t("steps.slot"),
		waitlist: t("waitlist.heading"),
		waitlistCode: t("steps.code"),
		waitlistDone: t("steps.done"),
	};

	const releaseHold = () => {
		if (state.hold) {
			const { holdId, holdToken } = state.hold;
			// Going back frees the time at once; a failure only leaves it to expire on its own.
			void client.booking.release.mutate({ holdId, holdToken }).catch(() => undefined);
		}
	};

	const restart = () => {
		releaseHold();
		update({ step: "slot", slotMs: null, hold: null, alternatives: [], notice: null });
	};

	const close = (open: boolean) => {
		if (!open && (state.step === "done" || state.step === "waitlistDone")) {
			setState(initialState);
		}
		onOpenChange(open);
	};

	let body: ReactNode;
	if (options.isError) {
		body = (
			<Notice tone="error" title={t("loadError")}>
				<Button intent="quiet" onPress={() => void options.refetch()}>
					{t("retry")}
				</Button>
			</Notice>
		);
	} else if (!options.data) {
		body = <SkeletonText lines={5} label={t("loading")} />;
	} else if (calendars.length === 0) {
		body = (
			<EmptyState
				title={t("unavailableTitle")}
				description={callHint ? `${t("unavailableBody")} ${callHint}` : t("unavailableBody")}
			/>
		);
	} else if (state.step === "reason") {
		body = (
			<ReasonStep
				calendars={calendars}
				calendarId={state.calendarId}
				typeId={state.typeId}
				communeCode={state.communeCode}
				onSubmit={(calendarId, typeId, communeCode) =>
					update({ calendarId, typeId, communeCode, slotMs: null, step: "slot", notice: null })
				}
			/>
		);
	} else if (state.step === "slot" && calendar && type) {
		body = (
			<SlotStep
				calendar={calendar}
				type={type}
				slotMs={state.slotMs}
				preselectMs={
					state.calendarId === preselect?.calendarId && state.typeId === preselect?.typeId
						? preselectSlotMs
						: null
				}
				callHint={callHint}
				onChange={(slotMs) => update({ slotMs })}
				onBack={onlyChoice ? null : () => update({ step: "reason" })}
				onSubmit={() => update({ step: "details", notice: null })}
				onWaitlist={
					calendar.waitlist
						? () =>
								update({
									step: "waitlist",
									waitlist: {
										...state.waitlist,
										email: state.waitlist.email || state.details.email,
									},
								})
						: null
				}
			/>
		);
	} else if (state.step === "details" && calendar && type && state.slotMs !== null) {
		body = (
			<DetailsStep
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={state.slotMs}
				commune={commune}
				details={state.details}
				notice={state.notice}
				onBack={() => update({ step: "slot", notice: null })}
				onDetails={(details) => update({ details })}
				onHeld={(hold) => update({ hold, step: "code", notice: null })}
				onTaken={(alternatives) => update({ alternatives, step: "taken", notice: null })}
			/>
		);
	} else if (state.step === "code" && calendar && type && state.slotMs !== null && state.hold) {
		body = (
			<CodeStep
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={state.slotMs}
				commune={commune}
				email={state.details.email}
				hold={state.hold}
				onResent={(sentAt) => setState((s) => (s.hold ? { ...s, hold: { ...s.hold, sentAt } } : s))}
				onBack={() => {
					releaseHold();
					update({ step: "details", hold: null });
				}}
				onRestart={restart}
				onDone={(result) => update({ result, step: "done", hold: null })}
				onTaken={(alternatives) =>
					update({ alternatives, step: "taken", hold: null, notice: null })
				}
			/>
		);
	} else if (state.step === "taken" && calendar) {
		body = (
			<TakenStep
				timeZone={calendar.timeZone}
				alternatives={state.alternatives}
				onPick={(slotMs, notice) => update({ slotMs, step: "details", notice })}
				onAgenda={() => update({ step: "slot", slotMs: null, alternatives: [] })}
			/>
		);
	} else if (state.step === "done" && calendar && type && state.result) {
		body = (
			<DoneStep
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				commune={commune}
				email={state.details.email}
				result={state.result}
				onClose={() => close(false)}
			/>
		);
	} else if (state.step === "waitlist" && calendar && type) {
		body = (
			<WaitlistStep
				calendar={calendar}
				type={type}
				details={state.waitlist}
				onDetails={(waitlist) => update({ waitlist })}
				onBack={() => update({ step: "slot" })}
				onJoined={(waitlistRequest) => update({ waitlistRequest, step: "waitlistCode" })}
			/>
		);
	} else if (state.step === "waitlistCode" && state.waitlistRequest) {
		const request = state.waitlistRequest;
		body = (
			<WaitlistCodeStep
				email={state.waitlist.email}
				request={request}
				onResent={(sentAt) => update({ waitlistRequest: { ...request, sentAt } })}
				onBack={() => update({ step: "waitlist", waitlistRequest: null })}
				onDone={() => update({ step: "waitlistDone", waitlistRequest: null })}
			/>
		);
	} else if (state.step === "waitlistDone") {
		body = <WaitlistDoneStep details={state.waitlist} onClose={() => close(false)} />;
	} else {
		body = <SkeletonText lines={5} label={t("loading")} />;
	}

	return (
		<Sheet
			isOpen={isOpen}
			onOpenChange={close}
			title={t("title")}
			closeLabel={t("close")}
			size="lg"
		>
			<div className="flex flex-col gap-6">
				<div className="flex flex-col gap-1">
					<p className="type-subtitle text-ink">{t("with", { practitioner: practitionerName })}</p>
					{state.step !== "done" && stepIndex >= 0 && options.data && calendars.length > 0 ? (
						<p className="type-caption text-ink">
							{t("step", {
								current: stepIndex + 1,
								total: steps.length,
								name: stepName[state.step],
							})}
						</p>
					) : null}
				</div>
				<StepHeading ref={heading} step={state.step} result={state.result} />
				{body}
			</div>
		</Sheet>
	);
}

function StepHeading({
	ref,
	step,
	result,
}: {
	ref: React.Ref<HTMLHeadingElement>;
	step: Step;
	result: BookingResult | null;
}) {
	const t = useTranslations("booking.panel");
	const titles: Record<Step, string> = {
		reason: t("reason.heading"),
		slot: t("slot.heading"),
		details: t("details.heading"),
		code: t("code.heading"),
		taken: t("taken.title"),
		done: result?.status === "pending" ? t("done.pendingTitle") : t("done.confirmedTitle"),
		waitlist: t("waitlist.heading"),
		waitlistCode: t("code.heading"),
		waitlistDone: t("waitlist.doneTitle"),
	};
	return (
		<h3 ref={ref} tabIndex={-1} className="type-title text-ink outline-none">
			{titles[step]}
		</h3>
	);
}
