import { decodeJwt, jwtVerify } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CALL_LIMITS, callOrigins, livekitConfig, teleconsultationEnabled } from "./config";
import { closeRoom, openRoom } from "./rooms";
import { newRoomName, participantToken, roomServiceToken } from "./token";
import { callState, callWindow, isWaiting, windowState } from "./window";

const ENV = {
	NODE_ENV: "test",
	FEATURE_BOOKING: "true",
	FEATURE_TELECONSULTATION: "true",
	LIVEKIT_URL: "wss://media.example.org/",
	LIVEKIT_API_KEY: "synthetic-key",
	LIVEKIT_API_SECRET: "synthetic-secret-used-in-tests-only",
} satisfies NodeJS.ProcessEnv;

const config = (() => {
	const value = livekitConfig(ENV);
	if (!value) throw new Error("The synthetic configuration is complete");
	return value;
})();

describe("the switch", () => {
	it("needs booking, its own flag and a complete media server", () => {
		expect(teleconsultationEnabled(ENV)).toBe(true);
		for (const name of [
			"FEATURE_BOOKING",
			"FEATURE_TELECONSULTATION",
			"LIVEKIT_URL",
			"LIVEKIT_API_KEY",
			"LIVEKIT_API_SECRET",
		]) {
			const env = { ...ENV, [name]: undefined };
			expect(teleconsultationEnabled(env), name).toBe(false);
			expect(callOrigins(env), name).toEqual([]);
		}
	});

	it("lets the call's pages reach the media server's two origins, and nothing else of its address", () => {
		expect(callOrigins(ENV)).toEqual(["wss://media.example.org", "https://media.example.org"]);
		expect(callOrigins({ ...ENV, LIVEKIT_URL: "ws://localhost:7880/path" })).toEqual([
			"ws://localhost:7880",
			"http://localhost:7880",
		]);
		expect(livekitConfig({ ...ENV, LIVEKIT_URL: "javascript:alert(1)" })).toBeNull();
	});
});

describe("access tokens", () => {
	const nowMs = 1_800_000_000_500;
	const room = newRoomName();

	it("are signed with the secret, for one room and one role, for two minutes", async () => {
		const token = await participantToken(config, { room, role: "patient" }, nowMs);
		const read = (secret: string, atMs: number) =>
			jwtVerify(token, new TextEncoder().encode(secret), { currentDate: new Date(atMs) });
		const { protectedHeader, payload } = await read(ENV.LIVEKIT_API_SECRET, nowMs);
		await expect(read("another-secret-used-in-tests-only", nowMs)).rejects.toThrow("signature");
		await expect(read(ENV.LIVEKIT_API_SECRET, nowMs + 120_000)).rejects.toThrow("exp");
		expect(protectedHeader).toEqual({ alg: "HS256", typ: "JWT" });
		expect(payload).toEqual({
			iss: ENV.LIVEKIT_API_KEY,
			sub: "patient",
			nbf: 1_800_000_000,
			exp: 1_800_000_120,
			video: {
				roomJoin: true,
				room,
				canSubscribe: true,
				canPublish: true,
				canPublishSources: ["camera", "microphone"],
				canPublishData: false,
				canUpdateOwnMetadata: false,
			},
		});
	});

	it("let the practitioner alone share a screen, and neither side manage rooms", async () => {
		const grants = async (role: "practitioner" | "patient") =>
			decodeJwt(await participantToken(config, { room, role }, nowMs)).video;
		expect(await grants("practitioner")).toMatchObject({
			canPublishSources: ["camera", "microphone", "screen_share", "screen_share_audio"],
		});
		for (const role of ["practitioner", "patient"] as const) {
			expect(await grants(role)).not.toHaveProperty("roomCreate");
			expect(await grants(role)).not.toHaveProperty("roomAdmin");
			expect(await grants(role)).not.toHaveProperty("roomRecord");
		}
		expect(decodeJwt(await roomServiceToken(config, nowMs)).video).toEqual({
			roomCreate: true,
		});
	});

	it("name rooms nobody can guess", () => {
		const names = new Set(Array.from({ length: 50 }, newRoomName));
		expect(names.size).toBe(50);
		for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_-]{43}$/);
	});
});

describe("the hours of a link", () => {
	const appointment = {
		startsAt: new Date("2027-01-11T09:00:00Z"),
		endsAt: new Date("2027-01-11T09:20:00Z"),
	};
	const at = (time: string) => windowState(appointment, Date.parse(`2027-01-11T${time}Z`));

	it("run from 10 minutes before the start to 30 minutes after the end", () => {
		expect(callWindow(appointment)).toEqual({
			opensAt: new Date("2027-01-11T08:50:00Z"),
			closesAt: new Date("2027-01-11T09:50:00Z"),
		});
		expect(at("08:49:59.999")).toBe("early");
		expect(at("08:50:00.000")).toBe("open");
		expect(at("09:49:59.999")).toBe("open");
		expect(at("09:50:00.000")).toBe("closed");
	});

	it("do not shut out a call under way, up to two hours after the planned end", () => {
		const admitted = { ...appointment, status: "confirmed", admittedAt: new Date(), endedAt: null };
		const state = (call: Parameters<typeof callState>[0], time: string) =>
			callState(call, Date.parse(`2027-01-11T${time}Z`));
		expect(state(admitted, "09:50:00.000")).toBe("open");
		expect(state(admitted, "11:19:59.999")).toBe("open");
		expect(state(admitted, "11:20:00.000")).toBe("closed");
		expect(state({ ...admitted, admittedAt: null }, "09:50:00.000")).toBe("closed");
		expect(state({ ...admitted, endedAt: new Date() }, "09:50:00.000")).toBe("closed");
		expect(state({ ...admitted, status: "cancelled_by_practice" }, "09:10:00.000")).toBe("closed");
	});

	it("count a patient as waiting only while their page says so", () => {
		const seen = new Date("2027-01-11T08:55:00Z");
		expect(isWaiting(null, seen.getTime())).toBe(false);
		expect(isWaiting(seen, seen.getTime() + CALL_LIMITS.waitingMs - 1)).toBe(true);
		expect(isWaiting(seen, seen.getTime() + CALL_LIMITS.waitingMs)).toBe(false);
	});
});

describe("the media server's rooms", () => {
	afterEach(() => vi.unstubAllGlobals());
	const answer = (respond: () => Response | Promise<Response>) => {
		const mock = vi.fn(async (_url: string, _init: RequestInit) => respond());
		vi.stubGlobal("fetch", mock);
		return mock;
	};

	it("are created for two and deleted by name", async () => {
		const mock = answer(() => new Response("{}"));
		await openRoom(config, "room-a");
		await closeRoom(config, "room-a");
		expect(mock.mock.calls.map(([url]) => url)).toEqual([
			"https://media.example.org/twirp/livekit.RoomService/CreateRoom",
			"https://media.example.org/twirp/livekit.RoomService/DeleteRoom",
		]);
		const bodies = mock.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
		expect(bodies[0]).toMatchObject({ name: "room-a", max_participants: 2 });
		expect(bodies[1]).toEqual({ room: "room-a" });
	});

	it("are closed when they are already gone", async () => {
		answer(() => new Response("{}", { status: 404 }));
		await expect(closeRoom(config, "room-a")).resolves.toBeUndefined();
		await expect(openRoom(config, "room-a")).rejects.toThrow("CreateRoom");
	});

	it("never put their name, nor the secret, in an error", async () => {
		const room = newRoomName();
		for (const respond of [
			() => new Response(`no such room ${room}`, { status: 500 }),
			() => Promise.reject(new Error(`connect failed for ${room}`)),
		]) {
			answer(respond);
			const error = await openRoom(config, room).then(
				() => null,
				(caught: Error) => caught,
			);
			expect(error).toBeInstanceOf(Error);
			const printed = `${error?.message} ${error?.stack} ${String(error?.cause)}`;
			expect(printed).not.toContain(room);
			expect(printed).not.toContain(ENV.LIVEKIT_API_SECRET);
		}
	});
});
