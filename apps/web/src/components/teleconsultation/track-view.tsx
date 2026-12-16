"use client";

import type { Track } from "livekit-client";
import { useEffect, useRef } from "react";

/** A picture of the call. Sound never comes from here: the other side's has its own element. */
export function TrackVideo({
	track,
	label,
	className,
}: {
	track: Track;
	label: string;
	className?: string;
}) {
	const element = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const video = element.current;
		if (!video) return;
		track.attach(video);
		return () => {
			track.detach(video);
		};
	}, [track]);
	return (
		<video ref={element} autoPlay playsInline muted aria-label={label} className={className} />
	);
}

/** The other side's voice. */
export function TrackAudio({ track }: { track: Track }) {
	const element = useRef<HTMLAudioElement>(null);
	useEffect(() => {
		const audio = element.current;
		if (!audio) return;
		track.attach(audio);
		return () => {
			track.detach(audio);
		};
	}, [track]);
	return (
		// biome-ignore lint/a11y/useMediaCaption: the live voice of a person, which nothing transcribes.
		<audio ref={element} autoPlay />
	);
}
