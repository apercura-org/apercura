import { bookingEnabled } from "~/server/booking/config";
import type { RateLimitRule } from "~/server/rate-limit";

const isOn = (value: string | undefined) => value === "true" || value === "1";

export interface LivekitConfig {
	/** What browsers connect to (`wss://media.example.org`). */
	url: string;
	/** The same server over HTTP, for its room service. */
	apiUrl: string;
	apiKey: string;
	apiSecret: string;
}

/** The media server, or null unless its three variables are set and its address is usable. */
export function livekitConfig(env: NodeJS.ProcessEnv = process.env): LivekitConfig | null {
	const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = env;
	if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return null;
	const origins = mediaOrigins(LIVEKIT_URL);
	if (!origins) return null;
	return {
		url: origins.socket,
		apiUrl: origins.http,
		apiKey: LIVEKIT_API_KEY,
		apiSecret: LIVEKIT_API_SECRET,
	};
}

/** The two origins of a media server, from either form of its address. */
function mediaOrigins(address: string): { socket: string; http: string } | null {
	const parsed = URL.parse(address);
	if (!parsed || !/^(?:wss?|https?):$/.test(parsed.protocol)) return null;
	const secure = parsed.protocol === "wss:" || parsed.protocol === "https:";
	return {
		socket: `${secure ? "wss" : "ws"}://${parsed.host}`,
		http: `${secure ? "https" : "http"}://${parsed.host}`,
	};
}

/**
 * Whether consultations by video are offered (FEATURE_TELECONSULTATION, off by default): part of
 * online booking, and nothing without a media server.
 */
export function teleconsultationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return bookingEnabled(env) && isOn(env.FEATURE_TELECONSULTATION) && livekitConfig(env) !== null;
}

/** What the call's pages may connect to: the socket, and the HTTP check made when it fails. */
export function callOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
	const config = teleconsultationEnabled(env) ? livekitConfig(env) : null;
	return config ? [config.url, config.apiUrl] : [];
}

const MINUTE_MS = 60_000;

/** Numbers of the calls, kept together so the tests and the docs read the same ones. */
export const CALL_LIMITS = {
	opensBeforeMs: 10 * MINUTE_MS,
	closesAfterMs: 30 * MINUTE_MS,
	/**
	 * A waiting patient's page says so every 4 s, or once a minute when browsers slow a page down in
	 * the background; silent for longer, they have left.
	 */
	waitingMs: 70_000,
	/** A token only opens the connection: the server renews it for whoever is connected. */
	tokenSeconds: 120,
	/** The practitioner and the patient. */
	maxParticipants: 2,
	/**
	 * The longest a call that began may run past the planned end: until then whoever lost the
	 * connection may come back, then the scheduled job closes the room.
	 */
	runsAfterMs: 120 * MINUTE_MS,
	requestTimeoutMs: 8_000,
	/** A patient's calls, per client IP: one page makes 15 a minute. */
	patientPerIp: { max: 240, windowSeconds: 60 } satisfies RateLimitRule,
	/** Tokens asked for one appointment, per side. */
	joinsPerCall: { max: 30, windowSeconds: 600 } satisfies RateLimitRule,
} as const;
