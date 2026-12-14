import { describe, expect, it, vi } from "vitest";
import { dutyNotFoundPath, dutyRouteAnswer } from "./duty-route";
import type { PlaceResolution } from "./queries/places";

const DISTRICT = {
	id: 1,
	kind: "department",
	code: "1",
	name: "Επαρχία Λευκωσίας",
	slug: "eparchia-lefkosias",
	departmentCode: "1",
} as const;
const STROVOLOS = {
	...DISTRICT,
	id: 11,
	kind: "commune",
	code: "1012",
	name: "Στρόβολος",
	slug: "strovolos",
} as const;

/** A synthetic places table: Strovolos, its former slug, and the district's. */
vi.mock("./db", () => ({ getSql: () => null }));
vi.mock("./queries/places", () => ({
	lookupPlace: async (
		_sql: unknown,
		country: string,
		dept: string,
		place: string | null,
	): Promise<PlaceResolution> => {
		if (country !== "CY") return { kind: "not_found" };
		if (dept === "lefkosia-palaia") {
			return { kind: "moved", departmentSlug: DISTRICT.slug, placeSlug: place };
		}
		if (dept !== DISTRICT.slug) return { kind: "not_found" };
		if (place === null) return { kind: "found", department: DISTRICT, place: null, isCity: false };
		if (place === "strovolos-palaio") {
			return { kind: "moved", departmentSlug: DISTRICT.slug, placeSlug: STROVOLOS.slug };
		}
		if (place === STROVOLOS.slug) {
			return { kind: "found", department: DISTRICT, place: STROVOLOS, isCity: false };
		}
		return { kind: "not_found" };
	},
}));

describe("the status of a page of on-duty pharmacies, decided in the proxy", () => {
	it("lets the pages of a market with a rota answer", async () => {
		for (const path of [
			"/cy/diimerevonta-farmakeia",
			"/cy/diimerevonta-farmakeia/eparchia-lefkosias",
			"/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos",
		]) {
			expect(await dutyRouteAnswer(path), path).toBeNull();
		}
	});

	it("leaves every other path alone", async () => {
		for (const path of ["/cy", "/cy/farmakeia", "/fr/pharmacie", "/fr/pharmacie-de-garde-x"]) {
			expect(await dutyRouteAnswer(path), path).toBeNull();
		}
	});

	it("answers 404 in a market without a rota, for an unknown place or a path too deep", async () => {
		expect(await dutyRouteAnswer("/fr/pharmacie-de-garde")).toEqual({
			kind: "not_found",
			locale: "fr",
		});
		expect(await dutyRouteAnswer("/es/farmacias-de-guardia/madrid")).toEqual({
			kind: "not_found",
			locale: "es-ES",
		});
		for (const path of [
			"/cy/diimerevonta-farmakeia/no-such",
			"/cy/diimerevonta-farmakeia/eparchia-lefkosias/no-such",
			"/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos/more",
		]) {
			expect(await dutyRouteAnswer(path), path).toEqual({ kind: "not_found", locale: "el-CY" });
		}
		expect(dutyNotFoundPath("el-CY")).toBe("/el-CY/pharmacie-de-garde/-");
	});

	it("moves a renamed place to its page (308)", async () => {
		expect(
			await dutyRouteAnswer("/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos-palaio"),
		).toEqual({ kind: "moved", path: "/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos" });
		expect(await dutyRouteAnswer("/cy/diimerevonta-farmakeia/lefkosia-palaia")).toEqual({
			kind: "moved",
			path: "/cy/diimerevonta-farmakeia/eparchia-lefkosias",
		});
	});
});
