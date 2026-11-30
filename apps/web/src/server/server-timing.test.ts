import { describe, expect, it } from "vitest";
import { serverTimingOf, timed, withServerTiming } from "./server-timing";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Server-Timing of the search's lookups", () => {
	it("sums each lookup's runs, in the order they first ran", async () => {
		const { value, serverTiming } = await withServerTiming(async () => {
			await timed("places", () => pause(5));
			await Promise.all([timed("across", () => pause(5)), timed("places", () => pause(5))]);
			return "done";
		});
		expect(value).toBe("done");
		expect(serverTiming).toMatch(/^places;dur=\d+\.\d;desc="2", across;dur=\d+\.\d;desc="1"$/);
	});

	it("records nothing, and changes nothing, outside a collection", async () => {
		expect(await timed("suggest", async () => 42)).toBe(42);
		const { serverTiming } = await withServerTiming(async () => null);
		expect(serverTiming).toBe("");
	});

	it("records a lookup that fails, and lets its error through", async () => {
		const failing = withServerTiming(() =>
			timed("across", async () => {
				throw new Error("cancelled");
			}),
		);
		await expect(failing).rejects.toThrow("cancelled");
	});

	it("carries names and durations only", () => {
		expect(
			serverTimingOf(
				new Map([
					["redirect", { ms: 12.345, count: 1 }],
					["listing", { ms: 0.04, count: 2 }],
				]),
			),
		).toBe('redirect;dur=12.3;desc="1", listing;dur=0.0;desc="2"');
	});
});
