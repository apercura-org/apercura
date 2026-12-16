import { describe, expect, it } from "vitest";
import { readContactLine } from "./optout";

describe("a line of a prospecting list", () => {
	it("finds its contacts whatever the order and the separator of the columns", () => {
		const line =
			"Dr Exemple Martin;01 99 00 09 99;Exemple.Martin@Example.TEST;10001234567;https://apercura.org/fr/praticien/exemple-martin-10001234567";
		expect(readContactLine(line)).toEqual({
			emails: ["exemple.martin@example.test"],
			phones: ["+33199000999"],
			nationalIds: ["10001234567"],
			urls: ["https://apercura.org/fr/praticien/exemple-martin-10001234567"],
		});
		expect(readContactLine("a@example.test\t+33 (0)1 99 00 09 99")).toMatchObject({
			emails: ["a@example.test"],
			phones: ["+33199000999"],
		});
	});

	it("reads one number however it is written", () => {
		for (const written of [
			"01 99 00 09 99",
			"01.99.00.09.99",
			"01-99-00-09-99",
			"0199000999",
			"+33199000999",
			"+33 1 99 00 09 99",
			"0033199000999",
			// What a spreadsheet leaves of it.
			"199000999",
			"33199000999",
		]) {
			expect(readContactLine(`Cabinet ; ${written} ; Paris`).phones, written).toContain(
				"+33199000999",
			);
		}
	});

	it("reads another country's number by its code", () => {
		expect(readContactLine("+32 2 555 12 12").phones).toEqual(["+3225551212"]);
	});

	it("keeps two contacts of one line apart", () => {
		expect(readContactLine("a@example.test, b@example.test / 0199000991 0199000992")).toMatchObject(
			{
				emails: ["a@example.test", "b@example.test"],
				phones: ["+33199000991", "+33199000992"],
			},
		);
	});

	it("finds nothing in a line that names no contact", () => {
		expect(readContactLine("Cabinet Exemple, 1 rue de l’Exemple, 75013 Paris")).toEqual({
			emails: [],
			phones: [],
			nationalIds: [],
			urls: [],
		});
	});

	it("reads Corsica's FINESS numbers", () => {
		expect(readContactLine("Pharmacie Exemple;2A9999001").nationalIds).toEqual(["2A9999001"]);
	});
});
