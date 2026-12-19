import { Time } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { dayFault, editedWeek, suggestedRange, weekOf } from "./edited-week";

const range = (key: string, opens: Time | null, closes: Time | null) => ({
	key,
	opens,
	closes,
	kind: "appointment" as const,
});

describe("the edited week", () => {
	it("gives back the week it was given, the end of a day included", () => {
		const week = {
			1: [
				{ start: "09:00", end: "12:30" },
				{ start: "14:00", end: "24:00" },
			],
			7: [{ start: "00:00", end: "24:00" }],
		};
		const edited = editedWeek(week);
		expect(edited[1][1]?.closes?.toString()).toBe("00:00:00");
		expect(weekOf(edited)).toEqual({ ...week, 2: [], 3: [], 4: [], 5: [], 6: [] });
	});

	it("names the field to correct", () => {
		const morning = range("a", new Time(9), new Time(12));
		expect(dayFault([morning, range("b", new Time(12), new Time(0))])).toBeNull();
		expect(dayFault([range("a", null, new Time(12))])).toEqual({
			key: "a",
			edge: "opens",
			reason: "missing",
		});
		expect(dayFault([range("a", new Time(9), null)])).toMatchObject({
			edge: "closes",
			reason: "missing",
		});
		expect(dayFault([morning, range("b", new Time(15), new Time(14))])).toEqual({
			key: "b",
			edge: "closes",
			reason: "order",
		});
		// Whatever the order they were typed in, the later range is the one at fault.
		expect(dayFault([range("b", new Time(11), new Time(13)), morning])).toEqual({
			key: "b",
			edge: "opens",
			reason: "overlap",
		});
	});

	it("suggests a morning, then an afternoon, then nothing", () => {
		const shown = (ranges: ReturnType<typeof range>[]) => {
			const { opens, closes } = suggestedRange(ranges);
			return [opens?.toString().slice(0, 5) ?? null, closes?.toString().slice(0, 5) ?? null];
		};
		expect(shown([])).toEqual(["09:00", "12:00"]);
		expect(shown([range("a", new Time(8), new Time(12))])).toEqual(["14:00", "18:00"]);
		expect(shown([range("a", new Time(14), new Time(18))])).toEqual([null, null]);
		expect(shown([range("a", new Time(14), new Time(0))])).toEqual([null, null]);
	});

	it("keeps the kind of each range, and saves the default as nothing", () => {
		const week = {
			2: [
				{ start: "09:00", end: "12:00", kind: "walk_in" as const },
				{ start: "14:00", end: "16:00" },
			],
		};
		const edited = editedWeek(week);
		expect(edited[2].map((item) => item.kind)).toEqual(["walk_in", "appointment"]);
		expect(weekOf(edited)[2]).toEqual(week[2]);
		expect(suggestedRange(edited[2].slice(0, 1)).kind).toBe("walk_in");
	});
});
