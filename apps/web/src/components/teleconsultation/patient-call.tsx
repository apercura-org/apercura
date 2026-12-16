"use client";

import { Button, EmptyState, Notice, SkeletonText } from "@apercura/ui";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { slotParts, slotTime } from "~/lib/slot-format";
import { useTRPCClient } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { bookingErrorCode } from "../booking/booking-types";
import { CallRoom } from "./call-room";
import { DeviceCheck } from "./device-check";
import { CALL_POLL_MS } from "./poll";
import type { Devices } from "./use-call";

type Status = inferRouterOutputs<AppRouter>["teleconsultation"]["patient"]["status"];

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The token of the link, from the fragment: never the query string, which servers log. */
function readToken(): string | null {
	const value = new URLSearchParams(window.location.hash.slice(1)).get("t");
	return value && TOKEN.test(value) ? value : null;
}

/**
 * The patient's side of a consultation by video, without an account: when the link opens, the
 * devices, the waiting room, then the call as soon as the practitioner lets them in. The waiting
 * room is this page telling the practice, every few seconds, that they are there.
 */
export function PatientCall({ emergency }: { emergency: string }) {
	const t = useTranslations("Teleconsultation.patient");
	const tTitle = useTranslations("taxonomy.title");
	const locale = useLocale();
	const client = useTRPCClient();
	const [token, setToken] = useState<string | null | undefined>(undefined);
	const [status, setStatus] = useState<Status | null>(null);
	const [problem, setProblem] = useState<"invalid" | "offline" | null>(null);
	const [devices, setDevices] = useState<Devices | null>(null);
	const [inCall, setInCall] = useState(false);
	const waitingRoom = useRef<HTMLHeadingElement>(null);
	const ready = devices !== null;

	useEffect(() => {
		const sync = () => setToken(readToken());
		sync();
		window.addEventListener("hashchange", sync);
		return () => window.removeEventListener("hashchange", sync);
	}, []);

	const refresh = useCallback(async () => {
		if (!token) return;
		try {
			setStatus(await client.teleconsultation.patient.status.mutate({ token, waiting: ready }));
			setProblem(null);
		} catch (error) {
			const unknown = bookingErrorCode(error) === "NOT_FOUND";
			setProblem(unknown ? "invalid" : "offline");
		}
	}, [client, token, ready]);

	const over = status?.phase === "closed" && !inCall;
	useEffect(() => {
		void refresh();
		if (over) return;
		const timer = window.setInterval(() => void refresh(), CALL_POLL_MS);
		return () => window.clearInterval(timer);
	}, [refresh, over]);

	const phase = status?.phase;
	// Only the end of the call takes the patient out of it, never the hours of the link.
	useEffect(() => {
		if (!ready) return;
		if (phase === "admitted") setInCall(true);
		if (phase === "ended") {
			setInCall(false);
			setDevices(null);
		}
	}, [phase, ready]);
	useEffect(() => {
		if (ready && !inCall) waitingRoom.current?.focus();
	}, [ready, inCall]);

	if (token === null || problem === "invalid") {
		return <EmptyState title={t("invalid.title")} description={t("invalid.body")} />;
	}
	if (!token || !status) {
		return problem ? (
			<Notice tone="error" title={t("offline")} />
		) : (
			<SkeletonText lines={4} label={t("loading")} />
		);
	}

	if (inCall && devices) {
		return (
			<CallRoom
				side="patient"
				devices={devices}
				access={() => client.teleconsultation.patient.join.mutate({ token })}
				onLeave={() => {
					setInCall(false);
					setDevices(null);
				}}
			/>
		);
	}

	const { titleCode, firstName, lastName } = status.practitioner;
	const title = titleCode && tTitle.has(titleCode as never) ? tTitle(titleCode as never) : null;
	const practitioner = [title, firstName, lastName].filter(Boolean).join(" ");
	const label = (date: Date) => {
		const parts = slotParts(date.getTime(), status.timeZone, locale);
		return `${parts.dateNoYear}, ${slotTime(parts)}`;
	};

	if (status.phase === "closed") {
		return <EmptyState title={t("closed.title")} description={t("closed.body")} />;
	}
	if (status.phase === "ended") {
		return (
			<div role="status">
				<EmptyState title={t("ended.title")} description={t("ended.body", { practitioner })} />
			</div>
		);
	}
	return (
		<div className="flex flex-col gap-6">
			<Notice tone="info" role="none" title={t("emergency", { numbers: emergency })} />
			<p className="text-body text-ink">
				{t("appointment", { practitioner, date: label(status.startsAt) })}
			</p>
			{problem ? <Notice tone="error" title={t("offline")} /> : null}
			{status.phase === "early" ? (
				<p role="status" className="text-body font-semibold text-ink">
					{t("early", { time: label(status.opensAt) })}
				</p>
			) : devices ? (
				<section aria-labelledby="waiting-room" className="flex flex-col gap-4">
					<h2
						id="waiting-room"
						ref={waitingRoom}
						tabIndex={-1}
						className="type-title text-ink outline-none"
					>
						{t("waiting.title")}
					</h2>
					<p role="status" className="max-w-[60ch] text-body text-ink">
						{t("waiting.body", { practitioner })}
					</p>
					<div>
						<Button intent="ink" size="lg" onPress={() => setDevices(null)}>
							{t("waiting.leave")}
						</Button>
					</div>
				</section>
			) : (
				<section aria-labelledby="before-call" className="flex flex-col gap-4">
					<h2 id="before-call" className="type-title text-ink">
						{t("before.title")}
					</h2>
					<p className="max-w-[60ch] text-body text-ink">{t("before.body", { practitioner })}</p>
					<DeviceCheck
						action={t(status.phase === "admitted" ? "before.join" : "before.wait")}
						onReady={setDevices}
					/>
				</section>
			)}
		</div>
	);
}
