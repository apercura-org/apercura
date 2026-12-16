import { describe, expect, it } from "vitest";
import { FAKE_WEBHOOK_SECRET as secret, signature } from "~/test/fake-stripe";
import { isSignedByStripe } from "./signature";

const NOW = Date.UTC(2026, 11, 16, 9);
const BODY = '{"id":"evt_1"}';
const bytes = (text: string) => new TextEncoder().encode(text);
const check = (header: string | null, over: { body?: string; nowMs?: number } = {}) =>
	isSignedByStripe({ body: bytes(over.body ?? BODY), header, secret, nowMs: over.nowMs ?? NOW });

describe("the signature of a webhook", () => {
	it("accepts Stripe's, over the exact bytes", () => {
		expect(check(signature(BODY, NOW))).toBe(true);
		expect(check(signature(BODY, NOW), { body: `${BODY} ` })).toBe(false);
		expect(check(signature(BODY, NOW, "whsec_other"))).toBe(false);
	});

	it("accepts either secret's while one replaces the other", () => {
		const [time, current] = signature(BODY, NOW).split(",");
		expect(check(`${time},v1=${"0".repeat(64)},${current}`)).toBe(true);
	});

	it("refuses one older or newer than five minutes", () => {
		const header = signature(BODY, NOW);
		const minutes = (count: number) => ({ nowMs: NOW + count * 60_000 });
		expect([-5, 5].map((count) => check(header, minutes(count)))).toEqual([true, true]);
		expect([-6, 6].map((count) => check(header, minutes(count)))).toEqual([false, false]);
	});

	it("refuses a header that signs nothing", () => {
		const [time, current = ""] = signature(BODY, NOW).split(",");
		for (const header of [
			null,
			"",
			"nonsense",
			time ?? "",
			current,
			// The scheme of test events, which anyone may have seen.
			`${time},${current.replace("v1=", "v0=")}`,
			`${time},v1=`,
			`${time},v1=zz`,
			`t=,${current}`,
			`t=NaN,${current}`,
		]) {
			expect(check(header), String(header)).toBe(false);
		}
	});
});
