import { describe, expect, it } from "vitest";
import { planBagIdentityTransition } from "./bag-identities";
import { nameMatchKeyCh } from "./names";
import type { ChFacility } from "./types";

function site(id: string, name: string, street = "Musterweg 42", kind = "CH_HOSPITAL"): ChFacility {
	return {
		source: "bag",
		lineNo: 1,
		idScheme: "CH-BAG",
		nationalId: id,
		professionCode: kind,
		name,
		qualifications: [],
		street,
		postcode: "8000",
		locality: "Zürich",
		cantonCode: "ZH",
		communeCode: null,
		latitude: null,
		longitude: null,
		phone: null,
		website: null,
		matchKeys: [nameMatchKeyCh(name)],
	};
}

describe("BAG identity transition", () => {
	it("preserves a renamed site's key with corroborating name and address", () => {
		const old = site("old", "Muster Klinik Beispiel AG");
		const current = site("new", "Beispiel Muster Klinik Zürich");
		expect(planBagIdentityTransition([old], [current])).toMatchObject({
			aliases: new Map([["new", "old"]]),
			unresolvedOld: 0,
			unresolvedNew: 0,
		});
	});
	it("uses the same operator to corroborate a unique physical site renamed in the new edition", () => {
		const old = {
			...site("old", "Tagesklinik Muster"),
			bagOperatorKey: "beispiel gesundheitsgruppe",
		};
		const current = { ...site("new", "Beispiel Ambulatorium"), bagOperatorKey: old.bagOperatorKey };
		expect(planBagIdentityTransition([old], [current]).aliases).toEqual(new Map([["new", "old"]]));
		expect(
			planBagIdentityTransition([old, { ...old, nationalId: "second" }], [current]).aliases.size,
		).toBe(0);
	});

	it("does not conflate unrelated sites at the same street or names at different addresses", () => {
		const old = site("old", "Muster Klinik Beispiel");
		for (const current of [
			site("new", "Andere Einrichtung"),
			site("new", "Muster Klinik Beispiel", "Anderer Weg 43"),
			site("new", "Muster Klinik Beispiel", "Musterweg 42", "CH_REHAB_CLINIC"),
		]) {
			expect(planBagIdentityTransition([old], [current]).aliases.size).toBe(0);
		}
	});
	it("does not replace an unchanged key or guess between co-located sites", () => {
		const old = site("old", "Muster Klinik Beispiel");
		expect(planBagIdentityTransition([old], [old, site("new", old.name)]).aliases.size).toBe(0);
		expect(
			planBagIdentityTransition([old, site("other", old.name)], [site("new", old.name)]).aliases
				.size,
		).toBe(0);
	});
});
