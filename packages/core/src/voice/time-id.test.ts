import { expect, it } from "vitest";
import { inventedFigures } from "./guard";
import { instantOfTimeId, timeId } from "./time-id";

it("names an instant and reads it back", () => {
	const instant = new Date("2026-12-18T08:30:00.000Z");
	expect(timeId(instant)).toBe("20261218T083000Z");
	expect(instantOfTimeId(timeId(instant))).toEqual(instant);
});

it("refuses anything else", () => {
	for (const id of ["", "2026-12-18T08:30:00Z", "20261318T083000Z", "demain"]) {
		expect(instantOfTimeId(id), id).toBeNull();
	}
});

it("gives the guard no clock time", () => {
	const known = { facts: ["20261218T083000Z"], heard: [] };
	expect(inventedFigures("À 8 h 30.", known)).toHaveLength(1);
});
