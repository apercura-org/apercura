"use client";

import { Button, Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";
import { TrackAudio, TrackVideo } from "./track-view";
import { type Devices, useCall } from "./use-call";

/**
 * A call for two: what is happening in words (announced as it changes), the pictures, then the
 * controls, each named by what it does next. The practitioner's side also shares a screen and
 * brings its own actions (letting the patient in, ending the call).
 */
export function CallRoom({
	side,
	access,
	devices,
	actions,
	onLeave,
}: {
	side: "practitioner" | "patient";
	access: () => Promise<{ url: string; token: string }>;
	devices: Devices;
	actions?: ReactNode;
	onLeave: () => void;
}) {
	const t = useTranslations("Teleconsultation.room");
	const call = useCall(access, devices);
	const { state, media } = call;
	const heading = useRef<HTMLHeadingElement>(null);
	// The page has just changed under the person's focus: the heading tells where they are now.
	useEffect(() => heading.current?.focus(), []);

	const here = state === "connected" || state === "reconnecting";
	const other = side === "practitioner" ? "patient" : "practitioner";
	const status =
		state !== "connected"
			? t(`state.${state}`)
			: media.otherPresent
				? t(media.otherMicrophone ? `present.${other}` : `muted.${other}`)
				: t(`absent.${other}`);
	const picture = media.screen ?? media.video;

	return (
		<section aria-labelledby="call-heading" className="flex flex-col gap-5">
			<h2
				id="call-heading"
				ref={heading}
				tabIndex={-1}
				className="type-title text-ink outline-none"
			>
				{t("title")}
			</h2>
			<p role="status" className="text-body text-ink">
				{status}
			</p>
			{media.audio.map((track) => (
				<TrackAudio key={track.sid ?? track.source} track={track} />
			))}
			{state === "lost" || state === "elsewhere" ? (
				<div>
					<Button intent="stamp" size="lg" onPress={call.retry}>
						{t(state === "lost" ? "retry" : "takeBack")}
					</Button>
				</div>
			) : null}
			{here && media.soundBlocked ? (
				<Notice tone="info" title={t("soundBlocked")}>
					<Button intent="ink" onPress={call.allowSound}>
						{t("allowSound")}
					</Button>
				</Notice>
			) : null}
			{call.problem ? (
				<Notice tone="error" title={t(`problem.${call.problem}.title`)}>
					{t(`problem.${call.problem}.body`)}
				</Notice>
			) : null}
			{here ? (
				<>
					<div className="relative aspect-[3/4] w-full overflow-hidden rounded-panel bg-paper-shade sm:aspect-video">
						{picture ? (
							<TrackVideo
								track={picture}
								label={t(media.screen ? "picture.screen" : `picture.${other}`)}
								className="size-full object-contain"
							/>
						) : (
							<p className="flex size-full items-center justify-center p-6 text-center text-body text-ink">
								{t(media.otherPresent ? `noPicture.${other}` : `absent.${other}`)}
							</p>
						)}
						{media.own ? (
							<TrackVideo
								track={media.own}
								label={t("picture.own")}
								className="absolute end-3 bottom-3 aspect-video w-28 rounded-field border border-field-edge bg-paper object-cover sm:w-44"
							/>
						) : null}
					</div>
					{/* biome-ignore lint/a11y/useSemanticElements: a fieldset groups form fields, these act at once. */}
					<div role="group" aria-label={t("controls")} className="flex flex-wrap gap-3">
						<Button
							intent="ink"
							size="lg"
							onPress={() => void call.set("microphone", !media.microphone)}
						>
							{t(media.microphone ? "microphoneOff" : "microphoneOn")}
						</Button>
						<Button intent="ink" size="lg" onPress={() => void call.set("camera", !media.camera)}>
							{t(media.camera ? "cameraOff" : "cameraOn")}
						</Button>
						{side === "practitioner" ? (
							<Button
								intent="ink"
								size="lg"
								onPress={() => void call.set("screen", !media.sharing)}
							>
								{t(media.sharing ? "screenOff" : "screenOn")}
							</Button>
						) : null}
					</div>
				</>
			) : null}
			<div className="flex flex-wrap gap-3">
				{actions}
				<Button intent="ink" size="lg" onPress={onLeave}>
					{t(state === "ended" ? "back" : "leave")}
				</Button>
			</div>
		</section>
	);
}
