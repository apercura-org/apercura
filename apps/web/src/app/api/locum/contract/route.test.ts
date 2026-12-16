/** The public generator's route: what it refuses, and that nothing typed is stored or logged. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDriver, setStorage } from "~/server/storage";
import { pdfText } from "~/test/pdf-text";

const limits = { allowed: true };
const proof = { valid: true };
const database = vi.fn();
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("~/server/db", () => ({
	// Any use but the rate limiter's, mocked below, is a failure.
	getDb: () => new Proxy({}, { get: (_, key) => database(key) }),
}));
vi.mock("~/server/rate-limit", () => ({
	clientRateLimitKey: (scope: string) => scope,
	consumeRateLimit: async () => limits.allowed,
}));
vi.mock("~/server/booking/proof", () => ({ verifyProof: async () => proof.valid }));

const { POST } = await import("./route");

const contract = {
	profession: "70",
	replaced: { name: "Camille Secretspecimen", rpps: "", address: "", council: "" },
	locum: { name: "", rpps: "", address: "", council: "" },
	place: "1 rue Secrète, 69001 Lyon",
	days: [{ date: "2027-01-12", part: "full" }],
	terms: {
		collectedBy: "practice",
		retrocessionPercent: 80,
		dailyMinimumCents: null,
		paymentDays: 15,
		travelAllowances: "locum",
		equipment: "un cabinet équipé",
		absenceReason: null,
		noticeDays: null,
		nonInstallation: null,
		installationWaiver: false,
	},
};

const post = (body: unknown, headers: Record<string, string> = {}) =>
	POST(
		new Request("http://localhost/api/locum/contract", {
			method: "POST",
			body: typeof body === "string" ? body : JSON.stringify(body),
			headers: { "sec-fetch-site": "same-origin", ...headers },
		}),
	);

describe("POST /api/locum/contract", () => {
	const storage = memoryDriver();
	const put = vi.spyOn(storage, "put");
	const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
		vi.spyOn(console, level).mockImplementation(() => {}),
	);
	const written = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, "write"));

	beforeEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.FEATURE_LOCUM_CONTRACTS = "true";
		limits.allowed = true;
		proof.valid = true;
		setStorage(storage);
		for (const spy of [...logs, ...written, put, database]) spy.mockClear();
	});
	afterEach(() => setStorage(undefined));

	const nothingKept = () => {
		expect(put).not.toHaveBeenCalled();
		expect(database).not.toHaveBeenCalled();
		const printed = [...logs, ...written].flatMap((spy) => spy.mock.calls.map(String)).join("\n");
		expect(printed).not.toMatch(/Secret|Secrète/);
	};

	it("returns the PDF at once, and stores and logs nothing", async () => {
		const response = await post({ contract, altcha: "proof" });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store, private");
		expect(response.headers.get("content-disposition")).toContain("attachment");
		const text = pdfText(new Uint8Array(await response.arrayBuffer()));
		expect(text).toContain("Camille Secretspecimen");
		expect(text).toContain("À compléter");
		expect(text).toContain("Pour signer sur papier");
		for (const spy of logs) expect(spy).not.toHaveBeenCalled();
		nothingKept();
	});

	it("repeats nothing of a form it refuses", async () => {
		const wrong = { ...contract, replaced: { ...contract.replaced, rpps: "Secret" } };
		for (const body of [{ contract: wrong, altcha: "proof" }, "{Secret", "null", "[]"]) {
			const response = await post(body);
			expect(response.status).toBe(400);
			expect(await response.text()).toBe('{"error":"INVALID"}');
		}
		nothingKept();
	});

	it("needs a proof, a budget, our own page and the two flags", async () => {
		proof.valid = false;
		expect((await post({ contract, altcha: "proof" })).status).toBe(400);
		proof.valid = true;
		expect((await post({ contract })).status).toBe(400);
		expect((await post({ contract, altcha: "x" }, { "sec-fetch-site": "cross-site" })).status).toBe(
			403,
		);
		expect((await post(`"${"x".repeat(70_000)}"`)).status).toBe(413);
		limits.allowed = false;
		expect((await post({ contract, altcha: "proof" })).status).toBe(429);
		limits.allowed = true;
		process.env.FEATURE_LOCUM_CONTRACTS = "false";
		expect((await post({ contract, altcha: "proof" })).status).toBe(404);
		process.env.FEATURE_LOCUM_CONTRACTS = "true";
		process.env.FEATURE_LOCUM = "false";
		expect((await post({ contract, altcha: "proof" })).status).toBe(404);
	});

	it("has no contract for dentists, nor a nurse's without a reason", async () => {
		for (const profession of ["40", "60"]) {
			const response = await post({ contract: { ...contract, profession }, altcha: "proof" });
			expect(response.status).toBe(400);
		}
	});
});
