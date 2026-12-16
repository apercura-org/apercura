"use client";

import { useLocale, useTranslations } from "next-intl";
import { slotParts } from "~/lib/slot-format";
import { useTRPCClient } from "~/trpc/client";
import type { BookingResult, HeldSlot } from "./booking-state";
import { BookingSummary, type HomeCommune } from "./booking-summary";
import type { BookingCalendar, BookingType } from "./booking-types";
import { CodeEntry } from "./code-entry";

/** The code of a booking: the time is held meanwhile, and confirmed or requested by the code. */
export function CodeStep({
	calendar,
	type,
	practitionerName,
	slotMs,
	commune,
	email,
	hold,
	onResent,
	onBack,
	onRestart,
	onDone,
	onTaken,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	practitionerName: string;
	slotMs: number;
	commune: HomeCommune | null;
	email: string;
	hold: HeldSlot;
	onResent: (sentAt: number) => void;
	onBack: () => void;
	onRestart: () => void;
	onDone: (result: BookingResult) => void;
	onTaken: (alternatives: Date[]) => void;
}) {
	const t = useTranslations("booking.panel");
	const locale = useLocale();
	const client = useTRPCClient();
	const heldUntil = slotParts(hold.expiresAt.getTime(), calendar.timeZone, locale).time;
	const ref = { holdId: hold.holdId, holdToken: hold.holdToken };

	const verify = async (code: string) => {
		const outcome = await client.booking.verify.mutate({ ...ref, code });
		if (outcome.status === "invalid_code") {
			return outcome.attemptsLeft;
		}
		if (outcome.status === "slot_taken") {
			onTaken(outcome.alternatives);
		} else {
			onDone({
				status: outcome.status,
				appointmentId: hold.holdId,
				startsAt: new Date(outcome.startsAt),
				pendingUntil: outcome.pendingUntil ? new Date(outcome.pendingUntil) : null,
			});
		}
		return null;
	};

	return (
		<CodeEntry
			email={email}
			sentAt={hold.sentAt}
			verify={verify}
			resend={async () => (await client.booking.resendCode.mutate(ref)).sendsLeft}
			errorText={(code) => t(`errors.${code}` as "errors.generic")}
			submitLabel={t("code.submit")}
			restartLabel={t("errors.restart")}
			onResent={onResent}
			onBack={onBack}
			onRestart={onRestart}
			held={t("code.held", { time: heldUntil })}
		>
			<BookingSummary
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={slotMs}
				commune={commune}
			/>
		</CodeEntry>
	);
}
