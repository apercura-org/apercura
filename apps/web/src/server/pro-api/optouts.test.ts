import { afterEach, describe, expect, it, vi } from "vitest";
import { contactFingerprint } from "../crypto/platform";
import { pageRefOf } from "./optouts";

const RPPS = "10001234567";

describe("the page an objection names", () => {
	it("reads an address of the directory, or a register's number alone", () => {
		const establishment = { country: "FR", idScheme: "FR-FINESS", nationalId: "759990001" };
		for (const value of [
			"759990001",
			" 759990001 ",
			"https://apercura.org/fr/etablissement/pharmacie-exemple-759990001",
			"https://apercura.org/fr-en/facility/pharmacie-exemple-759990001?utm=1#top",
		]) {
			expect(pageRefOf(value), value).toEqual(establishment);
		}
	});

	it("reads an address copied with what follows the page's own", () => {
		expect(pageRefOf("https://apercura.org/at/arzt/max-beispiel-w7983?from=list#top")).toEqual({
			country: "AT",
			idScheme: "AT-WIEN",
			nationalId: "7983",
		});
	});

	it("does not read another market's number as a FINESS number", () => {
		expect(pageRefOf("https://apercura.org/cz/lekar/ordinace-priklad-759990001")).toMatchObject({
			country: "CZ",
		});
	});

	it("refuses what names no page", () => {
		for (const value of ["", "nobody", `${RPPS}0`, "https://example.test/"]) {
			expect(pageRefOf(value), value).toBeNull();
		}
	});
});

describe("a contact's fingerprint", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("is keyed, the same however the contact is written, and different for each list", () => {
		vi.stubEnv("BLIND_INDEX_KEY", Buffer.alloc(32, 1).toString("base64"));
		const print = contactFingerprint("01 99 00 09 99", "phone", "list");
		expect(contactFingerprint("+33199000999", "phone", "list")).toBe(print);
		expect(contactFingerprint("+33199000999", "phone", "other")).not.toBe(print);
		expect(() => contactFingerprint("nobody", "email", "list")).toThrow(RangeError);
		vi.stubEnv("BLIND_INDEX_KEY", Buffer.alloc(32, 2).toString("base64"));
		expect(contactFingerprint("+33199000999", "phone", "list")).not.toBe(print);
	});

	it("says that the key is missing, not that the contact is wrong", () => {
		vi.stubEnv("BLIND_INDEX_KEY", "");
		expect(() => contactFingerprint("+33199000999", "phone", "list")).toThrow(/not configured/);
		expect(() => contactFingerprint("+33199000999", "phone", "list")).not.toThrow(RangeError);
	});
});
