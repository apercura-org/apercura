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

/** Two Spanish provinces: Madrid, which a rota covers, and València, which none does. */
const ES_PROVINCES = {
	madrid: {
		id: 28,
		kind: "department",
		code: "28",
		name: "Madrid",
		slug: "madrid",
		departmentCode: "28",
	},
	"valencia-valencia": {
		id: 46,
		kind: "department",
		code: "46",
		name: "València/Valencia",
		slug: "valencia-valencia",
		departmentCode: "46",
	},
} as const;

/** A synthetic places table: Strovolos, its former slug, and the district's; two provinces. */
vi.mock("./db", () => ({ getSql: () => null }));
vi.mock("./queries/places", () => ({
	lookupPlace: async (
		_sql: unknown,
		country: string,
		dept: string,
		place: string | null,
	): Promise<PlaceResolution> => {
		if (country === "ES") {
			const province = ES_PROVINCES[dept as keyof typeof ES_PROVINCES];
			if (!province) return { kind: "not_found" };
			const commune =
				place === null
					? null
					: ({ ...province, id: province.id * 1000, kind: "commune", slug: place } as const);
			return { kind: "found", department: province, place: commune, isCity: false };
		}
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

	it("serves a guide page for a place no rota of its market covers", async () => {
		expect(await dutyRouteAnswer("/es/farmacias-de-guardia")).toBeNull();
		expect(await dutyRouteAnswer("/es/farmacias-de-guardia/madrid")).toBeNull();
		expect(await dutyRouteAnswer("/es/farmacias-de-guardia/madrid/madrid")).toBeNull();
		for (const path of [
			"/es/farmacias-de-guardia/valencia-valencia",
			"/es/farmacias-de-guardia/valencia-valencia/valencia",
		]) {
			expect(await dutyRouteAnswer(path), path).toEqual({ kind: "guide" });
		}
	});

	it("serves every market's hub, a guide where it has no rota", async () => {
		for (const path of [
			"/fr/pharmacie-de-garde",
			"/at/apotheken-notdienst",
			"/gb/on-duty-pharmacies",
		]) {
			expect(await dutyRouteAnswer(path), path).toEqual({ kind: "guide" });
		}
	});

	it("leaves every other path alone", async () => {
		for (const path of ["/cy", "/cy/farmakeia", "/fr/pharmacie", "/fr/pharmacie-de-garde-x"]) {
			expect(await dutyRouteAnswer(path), path).toBeNull();
		}
	});

	it("answers 404 below the hub of a market without pharmacy pages, for an unknown place or a path too deep", async () => {
		expect(await dutyRouteAnswer("/at/apotheken-notdienst/wien")).toEqual({
			kind: "not_found",
			locale: "de-AT",
		});
		expect(await dutyRouteAnswer("/de/apotheken-notdienst/berlin")).toEqual({
			kind: "not_found",
			locale: "de-DE",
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
