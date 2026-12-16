import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { httpsServer, type TestAnswer, type TestServer } from "~/test/calendar-server";
import { SYNC_LIMITS } from "./config";
import { configureNetwork, isAllowedAddress, parseAddress, safeRequest } from "./safe-request";

describe("addresses the server may call", () => {
	const PUBLIC = [
		"93.184.215.14",
		"8.8.8.8",
		"172.32.0.1",
		"2606:2800:21f:cb07:6820:80da:af6b:8b2c",
	];
	const PRIVATE = ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.10", "fd12:3456::1"];
	const NEVER = [
		"0.0.0.0",
		"127.0.0.1",
		"127.8.9.10",
		"169.254.169.254",
		"100.64.0.1",
		"168.63.129.16",
		"192.0.2.1",
		"198.18.0.1",
		"224.0.0.251",
		"255.255.255.255",
		"::",
		"::1",
		"0:0:0:0:0:0:0:1",
		// An IPv4 address inside an IPv6 one: mapped, compatible, translated, 6to4, Teredo.
		"::ffff:127.0.0.1",
		"::ffff:7f00:1",
		"::ffff:10.0.0.1",
		"::127.0.0.1",
		"64:ff9b::7f00:1",
		"64:ff9b:1::a00:1",
		"2002:7f00:1::",
		"2001:0:4136:e378:8000:63bf:3fff:fdd2",
		"fe80::1",
		"fe80::1%eth0",
		"fec0::1",
		"ff02::1",
		"2001:db8::1",
		"fd00:ec2::254",
		"fd20:ce::254",
		"localhost",
		"",
	];

	it.each(PUBLIC)("%s is public", (address) => {
		expect(isAllowedAddress(address, false)).toBe(true);
		expect(isAllowedAddress(address, true)).toBe(true);
	});
	it.each(PRIVATE)("%s needs the setting for private networks", (address) => {
		expect(isAllowedAddress(address, false)).toBe(false);
		expect(isAllowedAddress(address, true)).toBe(true);
	});
	it.each(NEVER)("%j is refused whatever the setting", (address) => {
		expect(isAllowedAddress(address, false)).toBe(false);
		expect(isAllowedAddress(address, true)).toBe(false);
	});

	it("reads the setting", () => {
		expect(isAllowedAddress("192.168.1.10")).toBe(false);
		process.env.CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS = "true";
		expect(isAllowedAddress("192.168.1.10")).toBe(true);
		delete process.env.CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS;
	});
});

describe("addresses people type", () => {
	it("takes https and webcal, and drops the fragment", () => {
		expect(parseAddress(" webcal://calendar.test/a.ics?key=1#x ").href).toBe(
			"https://calendar.test/a.ics?key=1",
		);
	});
	it.each([
		"http://calendar.test/",
		"file:///etc/passwd",
		"ftp://calendar.test/",
		"https://ada:secret@calendar.test/",
		"calendar.test",
		"",
	])("refuses %j", (address) => {
		expect(() => parseAddress(address)).toThrow("SYNC_ADDRESS_REFUSED");
	});
});

describe("requests to a calendar", { timeout: 20_000 }, () => {
	let server: TestServer;
	const credentials = { username: "ada", password: "synthetic" };
	const at = (path: string, name = "calendar.test") => `${server.origin(name)}${path}`;

	beforeAll(async () => {
		server = await httpsServer(
			["calendar.test", "other.test"],
			({ path }): TestAnswer | undefined => {
				const to = new URLSearchParams(path.split("?")[1]).get("to");
				if (to) return { status: 302, headers: { location: to } };
				const left = /^\/hops\/(\d)$/.exec(path)?.[1];
				if (left && left !== "0") {
					return { status: 301, headers: { location: `/hops/${Number(left) - 1}` } };
				}
				if (path === "/hang") return undefined;
				if (path === "/large") {
					return { status: 200, body: Buffer.alloc(SYNC_LIMITS.maxBytes + 1) };
				}
				if (path === "/compressed") {
					return { status: 200, headers: { "content-encoding": "gzip" }, body: "x" };
				}
				return { status: 200, headers: { etag: '"1"' }, body: "read" };
			},
		);
	});
	afterAll(async () => {
		configureNetwork(undefined);
		await server.close();
	});
	afterEach(() => {
		server.requests.length = 0;
	});

	it("answers with the body and the headers", async () => {
		configureNetwork(server.network);
		const response = await safeRequest({ url: at("/a.ics"), credentials });
		expect(response).toMatchObject({ status: 200, body: "read", url: at("/a.ics") });
		expect(response.header("etag")).toBe('"1"');
		expect(server.requests[0]?.headers.authorization).toBe(
			`Basic ${Buffer.from("ada:synthetic").toString("base64")}`,
		);
	});

	it("follows three redirects and no more", async () => {
		configureNetwork(server.network);
		expect((await safeRequest({ url: at("/hops/3") })).status).toBe(200);
		await expect(safeRequest({ url: at("/hops/4") })).rejects.toThrow("SYNC_UNREACHABLE");
	});

	it("drops the credentials when a redirect leaves the origin, even if it comes back", async () => {
		configureNetwork(server.network);
		const back = encodeURIComponent(at("/a.ics"));
		const away = encodeURIComponent(`${at("/", "other.test")}?to=${back}`);
		await safeRequest({ url: at(`/?to=${away}`), credentials });
		expect(
			server.requests.map(({ headers }) => [
				headers.host?.split(":")[0],
				headers.authorization !== undefined,
			]),
		).toEqual([
			["calendar.test", true],
			["other.test", false],
			["calendar.test", false],
		]);
	});

	it.each([
		"https://127.0.0.1/",
		"https://[::1]/",
		"https://[::ffff:127.0.0.1]/",
		"https://2130706433/",
		"https://0x7f.1/",
		"https://169.254.169.254/latest/meta-data/",
		"https://private.test/",
		"http://calendar.test/",
		"file:///etc/passwd",
	])("refuses %s, typed or as a redirect", async (address) => {
		// The server of this test answers the first request; then the real rule applies.
		let allowed = 0;
		configureNetwork({
			...server.network,
			isAllowed: (ip) => {
				allowed -= 1;
				return allowed >= 0 || isAllowedAddress(ip, false);
			},
		});
		await expect(safeRequest({ url: address })).rejects.toThrow("SYNC_ADDRESS_REFUSED");
		expect(server.requests).toHaveLength(0);
		allowed = 1;
		await expect(safeRequest({ url: at(`/?to=${encodeURIComponent(address)}`) })).rejects.toThrow(
			"SYNC_ADDRESS_REFUSED",
		);
		expect(server.requests).toHaveLength(1);
	});

	it("refuses a name with one private address among public ones", async () => {
		configureNetwork({
			...server.network,
			resolve: async () => ["93.184.215.14", "192.168.1.1"],
			isAllowed: (ip) => isAllowedAddress(ip, false),
		});
		await expect(safeRequest({ url: at("/a.ics") })).rejects.toThrow("SYNC_ADDRESS_REFUSED");
	});

	it("resolves the name once and connects to the address it checked", async () => {
		const asked: string[] = [];
		configureNetwork({
			...server.network,
			// What a rebinding name would do: another address the second time.
			resolve: async (host) => {
				asked.push(host);
				return asked.length === 1 ? ["127.0.0.1"] : ["10.0.0.5"];
			},
		});
		expect((await safeRequest({ url: at("/a.ics") })).status).toBe(200);
		expect(asked).toEqual(["calendar.test"]);
	});

	it("refuses a certificate for another name, or from an unknown authority", async () => {
		configureNetwork({ ...server.network, resolve: async () => ["127.0.0.1"] });
		await expect(safeRequest({ url: at("/", "evil.test") })).rejects.toThrow("SYNC_UNREACHABLE");
		const { ca: _ca, ...withoutAuthority } = server.network;
		configureNetwork(withoutAuthority);
		await expect(safeRequest({ url: at("/") })).rejects.toThrow("SYNC_UNREACHABLE");
		expect(server.requests).toHaveLength(0);
	});

	it("never sends what is written to a redirect", async () => {
		configureNetwork(server.network);
		const to = encodeURIComponent(at("/", "other.test"));
		const response = await safeRequest({ url: at(`/?to=${to}`), method: "PUT", body: "event" });
		expect(response.status).toBe(302);
		expect(server.requests).toHaveLength(1);
	});

	it("gives up on answers that are too large, compressed or too slow", async () => {
		configureNetwork(server.network);
		await expect(safeRequest({ url: at("/large") })).rejects.toThrow("SYNC_TOO_LARGE");
		await expect(safeRequest({ url: at("/compressed") })).rejects.toThrow("SYNC_UNREACHABLE");
		const started = Date.now();
		await expect(safeRequest({ url: at("/hang"), deadlineMs: started + 300 })).rejects.toThrow(
			"SYNC_UNREACHABLE",
		);
		expect(Date.now() - started).toBeLessThan(5_000);
		expect(SYNC_LIMITS).toMatchObject({ requestTimeoutMs: 10_000, maxBytes: 5 * 1024 * 1024 });
	});
});
