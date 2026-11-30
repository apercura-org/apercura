import { describe, expect, it } from "vitest";
import { placeHint } from "./places";

describe("placeHint", () => {
	it("gives a French place its department's code and name", () => {
		expect(placeHint({ departmentCode: "69", departmentName: "Rhône" }, "FR")).toBe("69 · Rhône");
	});

	it("gives a place of any other market its department's name, never an internal code", () => {
		// Tailte Éireann's id of County Kerry, which no reader knows Kerry by.
		const dingle = { departmentCode: "70000", departmentName: "County Kerry" };
		expect(placeHint(dingle, "IE")).toBe("County Kerry");
		expect(placeHint({ departmentCode: "CZ0100", departmentName: "Praha" }, "CZ")).toBe("Praha");
	});

	it("says nothing when the place has no department", () => {
		expect(placeHint({ departmentCode: null, departmentName: null }, "FR")).toBe("");
		expect(placeHint({ departmentCode: "70000", departmentName: null }, "IE")).toBe("");
	});
});
