import { describe, expect, it } from "vitest";
import { EMAIL_INTERVAL_MS, planEmail, type WaitingEmail } from "./email";

const NOW = Date.parse("2027-01-12T09:00:00Z");
const MINUTE = 60_000;

const row = (id: string, values: Partial<WaitingEmail> = {}): WaitingEmail => ({
	id,
	urgent: false,
	read: false,
	attempts: 0,
	nextAttemptAt: NOW - MINUTE,
	leaseUntil: null,
	...values,
});

describe("what leaves in one email", () => {
	it("gathers everything due when nothing was sent in the last hour", () => {
		const plan = planEmail([row("a"), row("b")], NOW - EMAIL_INTERVAL_MS, NOW);
		expect(plan).toEqual({ send: ["a", "b"], skip: [], dead: [], defer: null });
		expect(planEmail([row("a")], null, NOW).send).toEqual(["a"]);
	});

	it("waits for the hour to end, then sends once", () => {
		const last = NOW - 10 * MINUTE;
		const plan = planEmail([row("a"), row("b")], last, NOW);
		expect(plan.send).toEqual([]);
		expect(plan.defer).toEqual({ ids: ["a", "b"], until: last + EMAIL_INTERVAL_MS });
	});

	it("sends an urgent event at once, with what was waiting", () => {
		const waiting = row("a", { nextAttemptAt: NOW + 50 * MINUTE });
		const plan = planEmail([waiting, row("b", { urgent: true })], NOW - 10 * MINUTE, NOW);
		expect(plan.send).toEqual(["a", "b"]);
	});

	it("leaves a row being retried to its own delay", () => {
		const retried = row("a", { attempts: 2, nextAttemptAt: NOW + 5 * MINUTE });
		expect(planEmail([retried, row("b", { urgent: true })], null, NOW).send).toEqual(["b"]);
		expect(planEmail([retried], null, NOW).send).toEqual([]);
	});

	it("skips what was read in the app and gives up what never ends", () => {
		const plan = planEmail(
			[row("a", { read: true }), row("b", { attempts: 6, leaseUntil: NOW - 1 }), row("c")],
			null,
			NOW,
		);
		expect(plan).toEqual({ send: ["c"], skip: ["a"], dead: ["b"], defer: null });
	});

	it("takes back a lapsed lease, and counts a live one as the hour's email", () => {
		const lapsed = row("a", { attempts: 1, leaseUntil: NOW - 1 });
		expect(planEmail([lapsed], null, NOW).send).toEqual(["a"]);
		const live = row("a", { attempts: 1, leaseUntil: NOW + MINUTE });
		const plan = planEmail([live, row("b")], null, NOW);
		expect(plan.send).toEqual([]);
		expect(plan.defer).toEqual({ ids: ["b"], until: NOW + EMAIL_INTERVAL_MS });
	});
});
