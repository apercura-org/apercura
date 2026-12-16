import { randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { CALL_LIMITS, type LivekitConfig } from "./config";

/*
 * Access tokens of the media server, made here rather than with its SDK: they are plain JWTs,
 * "JWT-based and signed with your API secret to prevent forgery"
 * (https://docs.livekit.io/frontends/authentication/tokens/), HS256 with the claims `iss` (API
 * key), `sub` (identity), `nbf`, `exp` and `video` (the grant).
 */

export type CallRole = "practitioner" | "patient";

function sign(
	config: LivekitConfig,
	claims: { sub?: string; video: Record<string, unknown> },
	nowMs: number,
): Promise<string> {
	const now = Math.floor(nowMs / 1000);
	return new SignJWT(claims)
		.setProtectedHeader({ alg: "HS256", typ: "JWT" })
		.setIssuer(config.apiKey)
		.setNotBefore(now)
		.setExpirationTime(now + CALL_LIMITS.tokenSeconds)
		.sign(new TextEncoder().encode(config.apiSecret));
}

/** An unguessable room name (256 bits): it says nothing of the appointment. */
export const newRoomName = () => randomBytes(32).toString("base64url");

/**
 * Lets one side into one room. The role is the whole identity: no name nor id reaches the media
 * server, and a side that connects again replaces its earlier connection, as the server keeps one
 * per identity. Grants left out default to allowed, so what nobody needs is refused in words.
 */
export function participantToken(
	config: LivekitConfig,
	{ room, role }: { room: string; role: CallRole },
	nowMs: number,
): Promise<string> {
	return sign(
		config,
		{
			sub: role,
			video: {
				roomJoin: true,
				room,
				canSubscribe: true,
				canPublish: true,
				canPublishSources:
					role === "practitioner"
						? ["camera", "microphone", "screen_share", "screen_share_audio"]
						: ["camera", "microphone"],
				canPublishData: false,
				canUpdateOwnMetadata: false,
			},
		},
		nowMs,
	);
}

/** Creating and deleting rooms (`roomCreate` covers both), for this server's own requests. */
export function roomServiceToken(config: LivekitConfig, nowMs: number): Promise<string> {
	return sign(config, { video: { roomCreate: true } }, nowMs);
}
