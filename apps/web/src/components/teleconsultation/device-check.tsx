"use client";

import { Button, Notice, Switch } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { Devices } from "./use-call";

type Problem = "denied" | "missing" | "busy";

const problemOf = (error: unknown): Problem => {
	const name = error instanceof Error ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError") return "denied";
	return name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "busy";
};

/** Asks for both devices, then for the microphone alone: a camera is never required. */
async function openDevices(): Promise<{ stream: MediaStream | null; problem: Problem | null }> {
	// Absent on a page that is not served over HTTPS.
	const media = navigator.mediaDevices as MediaDevices | undefined;
	if (!media) return { stream: null, problem: "missing" };
	try {
		return { stream: await media.getUserMedia({ audio: true, video: true }), problem: null };
	} catch (error) {
		const problem = problemOf(error);
		try {
			return { stream: await media.getUserMedia({ audio: true }), problem };
		} catch {
			return { stream: null, problem };
		}
	}
}

/**
 * Tries the camera and the microphone before a call, only once the person asks to: the browser's
 * question then has a reason. Nothing leaves the device. Whatever the outcome, they may enter.
 */
export function DeviceCheck({
	action,
	isPending = false,
	onReady,
}: {
	/** The label of the button that goes on. */
	action: string;
	isPending?: boolean;
	onReady: (devices: Devices) => void;
}) {
	const t = useTranslations("Teleconsultation.devices");
	const [checking, setChecking] = useState(false);
	const [result, setResult] = useState<{
		stream: MediaStream | null;
		problem: Problem | null;
	} | null>(null);
	const [camera, setCamera] = useState(true);
	const [level, setLevel] = useState(0);
	const [heard, setHeard] = useState(false);
	const preview = useRef<HTMLVideoElement>(null);
	const stream = result?.stream ?? null;
	const hasCamera = (stream?.getVideoTracks().length ?? 0) > 0;

	useEffect(() => {
		if (!stream) return;
		if (preview.current) preview.current.srcObject = stream;
		const audio = new AudioContext();
		const analyser = audio.createAnalyser();
		audio.createMediaStreamSource(stream).connect(analyser);
		const samples = new Float32Array(analyser.fftSize);
		const timer = window.setInterval(() => {
			analyser.getFloatTimeDomainData(samples);
			const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
			setLevel(peak);
			if (peak > 0.05) setHeard(true);
		}, 200);
		return () => {
			window.clearInterval(timer);
			void audio.close();
			for (const track of stream.getTracks()) track.stop();
		};
	}, [stream]);

	const check = async () => {
		setChecking(true);
		setHeard(false);
		setResult(await openDevices());
		setChecking(false);
	};

	return (
		<div className="flex max-w-xl flex-col gap-5">
			<p className="text-body text-ink">{t("intro")}</p>
			<div>
				<Button intent="ink" size="lg" isPending={checking} onPress={() => void check()}>
					{result ? t("again") : t("check")}
				</Button>
			</div>
			<div aria-live="polite" className="flex flex-col gap-4">
				{result?.problem ? (
					<Notice tone="error" role="none" title={t(`${result.problem}.title`)}>
						{t(`${result.problem}.body`)}
					</Notice>
				) : null}
				{stream ? (
					<p className="text-body text-ink">
						{[t(hasCamera ? "cameraWorks" : "noCamera"), t(heard ? "heard" : "speak")].join(" ")}
					</p>
				) : null}
			</div>
			{stream ? (
				<div className="flex flex-col gap-4">
					{hasCamera ? (
						<video
							ref={preview}
							autoPlay
							playsInline
							muted
							aria-label={t("preview")}
							className="aspect-video w-full rounded-panel bg-paper-shade object-cover"
						/>
					) : null}
					<div className="flex flex-col gap-1">
						<span id="microphone-level" className="text-meta text-ink">
							{t("level")}
						</span>
						<meter
							aria-labelledby="microphone-level"
							min={0}
							max={1}
							value={Math.min(1, level)}
							className="h-4 w-full"
						/>
					</div>
				</div>
			) : null}
			<Switch isSelected={camera} onChange={setCamera}>
				{t("useCamera")}
			</Switch>
			<div>
				<Button
					intent="stamp"
					size="lg"
					isPending={isPending}
					onPress={() =>
						onReady({
							microphone: result === null || stream !== null,
							camera: camera && (result === null || hasCamera),
						})
					}
				>
					{action}
				</Button>
			</div>
		</div>
	);
}
