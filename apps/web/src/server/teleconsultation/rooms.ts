import { CALL_LIMITS, type LivekitConfig } from "./config";
import { roomServiceToken } from "./token";

/** The media server did not do what was asked. Carries no room name: errors are logged. */
export class MediaServerError extends Error {
	constructor(method: string, reason: string) {
		super(`Media server: ${method} failed (${reason})`);
		this.name = "MediaServerError";
	}
}

/**
 * One call of the room service: a POST of JSON to `/twirp/livekit.RoomService/<MethodName>` with a
 * bearer token (https://docs.livekit.io/reference/other/roomservice-api/).
 */
async function roomService(
	config: LivekitConfig,
	method: "CreateRoom" | "DeleteRoom",
	body: Record<string, string | number>,
): Promise<{ found: boolean }> {
	const token = await roomServiceToken(config, Date.now());
	let response: Response;
	try {
		response = await fetch(`${config.apiUrl}/twirp/livekit.RoomService/${method}`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
			redirect: "error",
			signal: AbortSignal.timeout(CALL_LIMITS.requestTimeoutMs),
		});
	} catch {
		// The cause is dropped on purpose: what `fetch` reports is not ours to vouch for.
		throw new MediaServerError(method, "unreachable");
	}
	await response.body?.cancel();
	if (response.status === 404) return { found: false };
	if (!response.ok) throw new MediaServerError(method, `status ${response.status}`);
	return { found: true };
}

/** Opens the room, or finds it open: creating a room that exists returns it. */
export async function openRoom(config: LivekitConfig, name: string): Promise<void> {
	const { found } = await roomService(config, "CreateRoom", {
		name,
		max_participants: CALL_LIMITS.maxParticipants,
		// The practitioner has the room opened and joins at once; the room outlives a lost connection.
		empty_timeout: 300,
		departure_timeout: 300,
	});
	if (!found) throw new MediaServerError("CreateRoom", "status 404");
}

/** Closes the room and disconnects whoever is in it. A room already gone is closed. */
export async function closeRoom(config: LivekitConfig, name: string): Promise<void> {
	await roomService(config, "DeleteRoom", { room: name });
}
