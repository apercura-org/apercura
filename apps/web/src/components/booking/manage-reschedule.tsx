"use client";

import { Button, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPCClient } from "~/trpc/client";
import { SlotWindow } from "./slot-window";

/**
 * Moving an appointment from the email link: the week's free times around the current one, the
 * nearest free times when the chosen one was taken meanwhile, then the move itself.
 */
export function ManageReschedule({
	token,
	appointmentId,
	timeZone,
	startMs,
	label,
	onMoved,
	onFailed,
	onCancel,
}: {
	token: string;
	appointmentId: string;
	timeZone: string;
	startMs: number;
	/** "lundi 3 mars, 09:30": a time as the patient reads it. */
	label: (ms: number) => string;
	onMoved: () => Promise<void>;
	onFailed: (error: unknown) => void;
	onCancel: () => void;
}) {
	const t = useTranslations("booking.manage");
	const client = useTRPCClient();
	const [newSlot, setNewSlot] = useState<number | null>(null);
	const [taken, setTaken] = useState<Date[] | null>(null);
	const reschedule = useMutation({
		mutationFn: (slotMs: number) =>
			client.booking.manage.reschedule.mutate({ token, startsAt: new Date(slotMs) }),
		onSuccess: (result) => {
			if (result.status === "slot_taken") {
				setTaken(result.alternatives);
				setNewSlot(null);
				return;
			}
			setTaken(null);
			return onMoved();
		},
		onError: onFailed,
	});

	return (
		<div className="flex flex-col gap-5">
			{taken ? (
				<Notice tone="info" role="alert" title={t("errors.INVALID_SLOT")}>
					{taken.length > 0 ? (
						<span className="flex flex-wrap gap-2 pt-1">
							{taken.map((start) => {
								const ms = new Date(start).getTime();
								return (
									<Button
										key={ms}
										intent="ink"
										className="tabular"
										onPress={() => {
											setNewSlot(ms);
											setTaken(null);
										}}
									>
										{label(ms)}
									</Button>
								);
							})}
						</span>
					) : null}
				</Notice>
			) : null}
			<p className="text-meta text-ink">{t("currentLegend", { slot: label(startMs) })}</p>
			<SlotWindow
				current={{
					startMs,
					short: t("currentShort"),
					spoken: t("currentSpoken"),
				}}
				queryKey={["manage", appointmentId]}
				timeZone={timeZone}
				load={(fromDate, days) => client.booking.manage.slots.mutate({ token, fromDate, days })}
				value={newSlot}
				onChange={setNewSlot}
			/>
			<div className="flex flex-wrap-reverse items-center justify-between gap-3">
				<Button intent="ink" size="lg" onPress={onCancel}>
					{t("rescheduleCancel")}
				</Button>
				{newSlot !== null ? (
					<Button
						intent="stamp"
						size="lg"
						isPending={reschedule.isPending}
						pendingLabel={t("loading")}
						onPress={() => reschedule.mutate(newSlot)}
					>
						{t("rescheduleSubmit", { slot: label(newSlot) })}
					</Button>
				) : null}
			</div>
		</div>
	);
}
