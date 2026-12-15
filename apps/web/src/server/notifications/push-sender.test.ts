import {
	createDecipheriv,
	createECDH,
	createPublicKey,
	generateKeyPairSync,
	hkdfSync,
	randomBytes,
	verify,
} from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pushVerdict } from "./push";
import { ForbiddenEndpointError, webPushSender } from "./push-sender";

const ENDPOINT = "https://updates.push.services.mozilla.com/wpush/v2/synthetic";

function vapidPair() {
	const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
	const { x = "", y = "", d = "" } = privateKey.export({ format: "jwk" });
	const point = Buffer.concat([
		Buffer.of(4),
		Buffer.from(x, "base64url"),
		Buffer.from(y, "base64url"),
	]);
	return {
		publicKey: point.toString("base64url"),
		privateKey: d,
		subject: "mailto:contact@apercura.example",
	};
}

/** A browser's side of a subscription, which can read what is sent to it. */
function browser() {
	const ecdh = createECDH("prime256v1");
	const publicKey = ecdh.generateKeys();
	const auth = randomBytes(16);
	return {
		p256dh: publicKey.toString("base64url"),
		auth: auth.toString("base64url"),
		/** RFC 8188 (aes128gcm) with the keys of RFC 8291, written from the specifications. */
		decrypt(body: Buffer): string {
			const salt = body.subarray(0, 16);
			const keyLength = body.readUInt8(20);
			const serverKey = body.subarray(21, 21 + keyLength);
			const record = body.subarray(21 + keyLength);
			const info = Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, serverKey]);
			const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(serverKey), auth, info, 32));
			const derive = (label: string, length: number) =>
				Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from(label), length));
			const key = derive("Content-Encoding: aes128gcm\0", 16);
			const decipher = createDecipheriv(
				"aes-128-gcm",
				key,
				derive("Content-Encoding: nonce\0", 12),
			);
			decipher.setAuthTag(record.subarray(-16));
			const plain = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]);
			// The last record ends with a 2, then zeros.
			return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
		},
	};
}

describe("sending a push message", () => {
	let server: Server | undefined;
	afterEach(() => {
		server?.closeAllConnections();
		server?.close();
		server = undefined;
	});

	/** A push service on this machine: the sender's request, sent there instead. */
	async function service(answer: (path: string) => { status: number; headers?: object } | null) {
		const requests: { path: string; headers: Record<string, unknown>; body: Buffer }[] = [];
		server = createServer((request, response) => {
			const chunks: Buffer[] = [];
			request.on("data", (chunk: Buffer) => chunks.push(chunk));
			request.on("end", () => {
				const path = request.url ?? "";
				requests.push({ path, headers: request.headers, body: Buffer.concat(chunks) });
				const reply = answer(path);
				if (reply) response.writeHead(reply.status, { ...reply.headers }).end();
			});
		});
		await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const local = (url: string, init: RequestInit) =>
			fetch(`http://127.0.0.1:${port}${new URL(url).pathname}`, init);
		return { requests, fetch: local };
	}

	it("encrypts for the browser, signs with the VAPID key, and sets the delay and urgency", async () => {
		const vapid = vapidPair();
		const device = browser();
		const { requests, fetch } = await service(() => ({ status: 201 }));
		const payload = JSON.stringify({ title: "Nouveau rendez-vous", body: "le 12 janvier à 10:00" });
		const answer = await webPushSender(vapid, { fetch })({
			endpoint: ENDPOINT,
			...device,
			payload,
			urgent: true,
		});
		expect(answer).toEqual({ status: 201, retryAfterMs: null });

		const [request] = requests;
		expect(request?.body.toString("utf8")).not.toContain("janvier");
		expect(device.decrypt(request?.body ?? Buffer.alloc(0))).toBe(payload);
		expect(request?.headers).toMatchObject({
			ttl: "86400",
			urgency: "high",
			"content-encoding": "aes128gcm",
			"content-length": String(request?.body.length),
		});

		const match = /^vapid t=([^,]+), k=(.+)$/.exec(String(request?.headers.authorization));
		expect(match?.[2]).toBe(vapid.publicKey);
		const [head = "", claims = "", signature = ""] = (match?.[1] ?? "").split(".");
		const point = Buffer.from(vapid.publicKey, "base64url");
		const key = createPublicKey({
			key: {
				kty: "EC",
				crv: "P-256",
				x: point.subarray(1, 33).toString("base64url"),
				y: point.subarray(33).toString("base64url"),
			},
			format: "jwk",
		});
		expect(
			verify(
				"sha256",
				Buffer.from(`${head}.${claims}`),
				{ key, dsaEncoding: "ieee-p1363" },
				Buffer.from(signature, "base64url"),
			),
		).toBe(true);
		const { aud, sub, exp } = JSON.parse(Buffer.from(claims, "base64url").toString("utf8"));
		expect({ aud, sub }).toEqual({ aud: new URL(ENDPOINT).origin, sub: vapid.subject });
		// RFC 8292: a day at most.
		expect(exp * 1_000 - Date.now()).toBeLessThan(24 * 3_600_000);
	});

	it("never follows a redirect", async () => {
		const { requests, fetch } = await service((path) =>
			path.startsWith("/wpush")
				? { status: 307, headers: { location: "/internal" } }
				: { status: 200 },
		);
		const { status } = await webPushSender(vapidPair(), { fetch })({
			endpoint: ENDPOINT,
			...browser(),
			payload: "{}",
			urgent: false,
		});
		expect(pushVerdict(status)).toBe("dead");
		expect(requests.map((request) => request.path)).toEqual(["/wpush/v2/synthetic"]);
		expect(requests[0]?.headers.urgency).toBe("normal");
	});

	it("gives up on a service that does not answer", async () => {
		const { fetch } = await service(() => null);
		await expect(
			webPushSender(vapidPair(), { fetch, timeoutMs: 50 })({
				endpoint: ENDPOINT,
				...browser(),
				payload: "{}",
				urgent: false,
			}),
		).rejects.toMatchObject({ name: "TimeoutError" });
	});

	it("reads how long a busy service asks to wait", async () => {
		const { fetch } = await service(() => ({ status: 429, headers: { "retry-after": "120" } }));
		const answer = await webPushSender(vapidPair(), { fetch })({
			endpoint: ENDPOINT,
			...browser(),
			payload: "{}",
			urgent: false,
		});
		expect(answer).toEqual({ status: 429, retryAfterMs: 120_000 });
	});

	it("requests nothing outside the known services, whatever was stored", async () => {
		const request = vi.fn<typeof fetch>();
		await expect(
			webPushSender(vapidPair(), { fetch: request })({
				endpoint: "https://169.254.169.254/latest/meta-data",
				...browser(),
				payload: "{}",
				urgent: false,
			}),
		).rejects.toBeInstanceOf(ForbiddenEndpointError);
		expect(request).not.toHaveBeenCalled();
	});
});

describe("what an answer means", () => {
	it.each([
		[200, "sent"],
		[201, "sent"],
		[404, "gone"],
		[410, "gone"],
		[429, "retry"],
		[500, "retry"],
		[503, "retry"],
		[0, "dead"],
		[302, "dead"],
		[400, "dead"],
		[403, "dead"],
		[413, "dead"],
	] as const)("%i: %s", (status, verdict) => {
		expect(pushVerdict(status)).toBe(verdict);
	});
});
