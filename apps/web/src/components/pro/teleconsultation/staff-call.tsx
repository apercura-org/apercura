"use client";

import { Button, Dialog, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { CallRoom } from "~/components/teleconsultation/call-room";
import { DeviceCheck } from "~/components/teleconsultation/device-check";
import { CALL_POLL_MS } from "~/components/teleconsultation/poll";
import type { Devices } from "~/components/teleconsultation/use-call";
import { useTRPC } from "~/trpc/client";
import { useAgendaFormat } from "../agenda/agenda-shared";

/**
 * The practitioner's side of a consultation by video: their own devices, then the open room,
 * where they let the patient in and end the call for both.
 */
export function StaffCall({
	organizationId,
	appointmentId,
}: {
	organizationId: string;
	appointmentId: string;
}) {
	const t = useTranslations("Teleconsultation.staff");
	const trpc = useTRPC();
	const query = useQuery({
		...trpc.teleconsultation.state.queryOptions({ organizationId, appointmentId }),
		refetchInterval: CALL_POLL_MS,
		// The patient may arrive while another window is in front.
		refetchIntervalInBackground: true,
	});
	const open = useMutation(trpc.teleconsultation.open.mutationOptions());
	const admit = useMutation(trpc.teleconsultation.admit.mutationOptions());
	const end = useMutation(trpc.teleconsultation.end.mutationOptions());
	const [devices, setDevices] = useState<Devices | null>(null);
	const [patient, setPatient] = useState("");
	const [confirming, setConfirming] = useState(false);
	const call = query.data;
	const when = useAgendaFormat(call?.timeZone ?? "UTC");

	if (query.isPending) return <SkeletonText lines={4} label={t("loading")} />;
	if (!call) {
		return (
			<Notice tone="error" title={t("loadFailed")}>
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{t("retry")}
				</Button>
			</Notice>
		);
	}

	const target = { organizationId, appointmentId };
	const waiting = call.patientWaiting && !call.admitted;

	const finish = () =>
		end.mutate(target, {
			onSuccess: async () => {
				setDevices(null);
				setConfirming(false);
				await query.refetch();
			},
			onError: () => setConfirming(false),
		});

	if (!devices) {
		return (
			<div className="flex flex-col gap-6">
				<p className="text-body text-ink">
					{t("when", { date: when.dateTime(call.startsAt), end: when.time(call.endsAt) })}
				</p>
				{call.state === "early" ? (
					<p role="status" className="text-body text-ink">
						{t("early", { time: when.dateTime(call.opensAt) })}
					</p>
				) : call.state === "closed" ? (
					<p role="status" className="text-body text-ink">
						{t("closed")}
					</p>
				) : call.mayJoin ? (
					<>
						<p role="status" className="text-body font-semibold text-ink">
							{call.endedAt ? t("ended") : waiting ? t("waiting") : t("notWaiting")}
						</p>
						<DeviceCheck action={t(call.endedAt ? "openAgain" : "open")} onReady={setDevices} />
					</>
				) : (
					<p className="text-body text-ink">{t("assistant")}</p>
				)}
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-6">
			<div role="status" className="flex flex-col gap-2 text-body text-ink">
				{patient ? <p className="font-semibold">{t("with", { name: patient })}</p> : null}
				{call.admitted ? null : <p>{waiting ? t("waiting") : t("notWaiting")}</p>}
			</div>
			{admit.isError || end.isError ? <Notice tone="error">{t("failed")}</Notice> : null}
			<CallRoom
				side="practitioner"
				devices={devices}
				access={async () => {
					const access = await open.mutateAsync(target);
					setPatient([access.patient.firstName, access.patient.lastName].filter(Boolean).join(" "));
					return access;
				}}
				onLeave={() => setDevices(null)}
				actions={
					<>
						{waiting ? (
							<Button
								intent="stamp"
								size="lg"
								isPending={admit.isPending}
								onPress={() => admit.mutate(target, { onSettled: () => void query.refetch() })}
							>
								{t("admit")}
							</Button>
						) : null}
						<Button intent="ink" size="lg" onPress={() => setConfirming(true)}>
							{t("end")}
						</Button>
					</>
				}
			/>
			<Dialog
				role="alertdialog"
				isOpen={confirming}
				onOpenChange={setConfirming}
				title={t("endTitle")}
				closeLabel={t("endKeep")}
			>
				<div className="flex flex-col gap-5">
					<p className="text-body text-ink">{t("endBody")}</p>
					<div className="flex flex-wrap gap-3">
						<Button intent="ink" size="lg" autoFocus onPress={() => setConfirming(false)}>
							{t("endKeep")}
						</Button>
						<Button intent="ink" size="lg" isPending={end.isPending} onPress={finish}>
							{t("end")}
						</Button>
					</div>
				</div>
			</Dialog>
		</div>
	);
}
