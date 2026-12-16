"use client";

import type { RemoteParticipant, Room, Track } from "livekit-client";
import { useCallback, useEffect, useRef, useState } from "react";

/** What a person lets the call use. Both may be off: one can listen, and be read on the screen. */
export interface Devices {
	microphone: boolean;
	camera: boolean;
}

export type CallDevice = keyof Devices | "screen";

export type CallState =
	| "connecting"
	| "connected"
	| "reconnecting"
	/** The connection failed or dropped for good: the person may try again. */
	| "lost"
	/** The same side connected from another window, which took its place. */
	| "elsewhere"
	/** The practitioner ended the consultation. */
	| "ended";

export interface CallMedia {
	otherPresent: boolean;
	otherMicrophone: boolean;
	video: Track | null;
	screen: Track | null;
	audio: Track[];
	own: Track | null;
	microphone: boolean;
	camera: boolean;
	sharing: boolean;
	/** The browser waits for a click before it plays any sound. */
	soundBlocked: boolean;
}

const NO_MEDIA: CallMedia = {
	otherPresent: false,
	otherMicrophone: false,
	video: null,
	screen: null,
	audio: [],
	own: null,
	microphone: false,
	camera: false,
	sharing: false,
	soundBlocked: false,
};

/**
 * One side of a call for two. `access` gives the address and a fresh token each time the page
 * connects. The media library is loaded here, when a call opens, and nowhere else; it logs
 * nothing, as its messages name the room.
 */
export function useCall(access: () => Promise<{ url: string; token: string }>, devices: Devices) {
	const [state, setState] = useState<CallState>("connecting");
	const [media, setMedia] = useState<CallMedia>(NO_MEDIA);
	const [problem, setProblem] = useState<CallDevice | null>(null);
	const [attempt, setAttempt] = useState(0);
	const room = useRef<Room | null>(null);
	const latest = useRef({ access, devices });
	useEffect(() => {
		latest.current = { access, devices };
	});

	// biome-ignore lint/correctness/useExhaustiveDependencies: each attempt connects again.
	useEffect(() => {
		let active = true;
		let own: Room | null = null;
		setState("connecting");
		setProblem(null);

		const connect = async () => {
			const [livekit, { url, token }] = await Promise.all([
				import("livekit-client"),
				latest.current.access(),
			]);
			if (!active) return;
			const { DisconnectReason, LogLevel, Room: CallRoom, RoomEvent, Track: CallTrack } = livekit;
			// Not the library's `setLogLevel`, which writes the level to the device's storage, or to
			// cookies without it: nothing is stored here.
			for (const name of Object.values(livekit.LoggerNames)) {
				livekit.getLogger(name).setDefaultLevel(LogLevel.silent);
			}
			const current = new CallRoom({ adaptiveStream: true, dynacast: true });
			own = current;
			room.current = current;

			const sync = () => {
				if (!active) return;
				const other: RemoteParticipant | undefined = [...current.remoteParticipants.values()][0];
				const me = current.localParticipant;
				const shown = (side: typeof other | typeof me, source: Track.Source) => {
					const publication = side?.getTrackPublication(source);
					return publication && !publication.isMuted ? (publication.track ?? null) : null;
				};
				setMedia({
					otherPresent: other !== undefined,
					otherMicrophone: other?.isMicrophoneEnabled ?? false,
					video: shown(other, CallTrack.Source.Camera),
					screen: shown(other, CallTrack.Source.ScreenShare),
					audio: [CallTrack.Source.Microphone, CallTrack.Source.ScreenShareAudio].flatMap(
						(source) => other?.getTrackPublication(source)?.track ?? [],
					),
					own: shown(me, CallTrack.Source.Camera),
					microphone: me.isMicrophoneEnabled,
					camera: me.isCameraEnabled,
					sharing: me.isScreenShareEnabled,
					soundBlocked: !current.canPlaybackAudio,
				});
			};
			current
				.on(RoomEvent.ParticipantConnected, sync)
				.on(RoomEvent.ParticipantDisconnected, sync)
				.on(RoomEvent.TrackSubscribed, sync)
				.on(RoomEvent.TrackUnsubscribed, sync)
				.on(RoomEvent.TrackMuted, sync)
				.on(RoomEvent.TrackUnmuted, sync)
				.on(RoomEvent.LocalTrackPublished, sync)
				.on(RoomEvent.LocalTrackUnpublished, sync)
				.on(RoomEvent.AudioPlaybackStatusChanged, sync)
				.on(RoomEvent.Reconnecting, () => active && setState("reconnecting"))
				.on(RoomEvent.Reconnected, () => {
					if (active) setState("connected");
					sync();
				})
				.on(RoomEvent.Disconnected, (reason) => {
					if (!active) return;
					setMedia(NO_MEDIA);
					setState(
						reason === DisconnectReason.DUPLICATE_IDENTITY
							? "elsewhere"
							: reason === DisconnectReason.ROOM_DELETED
								? "ended"
								: "lost",
					);
				});

			await current.connect(url, token);
			if (!active) return;
			setState("connected");
			sync();
			// One after the other: a refused camera never keeps the microphone from opening.
			const wanted = latest.current.devices;
			for (const [device, open] of [
				["microphone", () => current.localParticipant.setMicrophoneEnabled(true)],
				["camera", () => current.localParticipant.setCameraEnabled(true)],
			] as const) {
				if (!wanted[device] || !active) continue;
				try {
					await open();
				} catch {
					if (active) setProblem(device);
				}
			}
			sync();
		};

		connect().catch(() => {
			if (active) setState("lost");
		});
		return () => {
			active = false;
			room.current = null;
			void own?.disconnect();
		};
	}, [attempt]);

	const set = useCallback(async (device: CallDevice, on: boolean) => {
		const me = room.current?.localParticipant;
		if (!me) return;
		setProblem(null);
		try {
			if (device === "microphone") await me.setMicrophoneEnabled(on);
			else if (device === "camera") await me.setCameraEnabled(on);
			else await me.setScreenShareEnabled(on, { audio: true });
			setMedia((before) => ({
				...before,
				microphone: me.isMicrophoneEnabled,
				camera: me.isCameraEnabled,
				sharing: me.isScreenShareEnabled,
			}));
		} catch (error) {
			// Closing the browser's window chooser is a choice, not a failure.
			const dismissed =
				device === "screen" && error instanceof Error && error.name === "NotAllowedError";
			if (!dismissed) setProblem(device);
		}
	}, []);

	return {
		state,
		media,
		problem,
		set,
		allowSound: () => void room.current?.startAudio(),
		retry: () => setAttempt((count) => count + 1),
	};
}
