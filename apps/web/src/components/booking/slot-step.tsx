"use client";

import { Button, Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPCClient } from "~/trpc/client";
import type { BookingCalendar, BookingType } from "./booking-types";
import { SlotWindow } from "./slot-window";
import { StepActions } from "./step-actions";

/** The time: the week's free slots, then on to the details (a time must be chosen first). */
export function SlotStep({
	calendar,
	type,
	slotMs,
	preselectMs = null,
	callHint,
	onChange,
	onBack,
	onSubmit,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	slotMs: number | null;
	/** A booking link's time (epoch ms): its window opens first, and it is selected if free. */
	preselectMs?: number | null;
	callHint?: string | undefined;
	onChange: (slotMs: number) => void;
	onBack: (() => void) | null;
	onSubmit: () => void;
}) {
	const t = useTranslations("booking.panel");
	const client = useTRPCClient();
	const [missing, setMissing] = useState(false);
	return (
		<div className="flex flex-col gap-6">
			<SlotWindow
				queryKey={["booking", calendar.id, type.id]}
				timeZone={calendar.timeZone}
				load={(fromDate, days) =>
					client.booking.slots.query({ calendarId: calendar.id, typeId: type.id, fromDate, days })
				}
				value={slotMs}
				preselect={preselectMs}
				onChange={(ms) => {
					setMissing(false);
					onChange(ms);
				}}
				emptyHint={callHint}
			/>
			{missing ? <Notice tone="error" title={t("slot.required")} /> : null}
			<StepActions
				onBack={onBack}
				primary={
					<Button
						intent="stamp"
						size="lg"
						onPress={() => (slotMs === null ? setMissing(true) : onSubmit())}
					>
						{t("continue")}
					</Button>
				}
			/>
		</div>
	);
}
