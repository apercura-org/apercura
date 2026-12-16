import { describe, expect, it } from "vitest";
import { publicPageUrl } from "./share";

const path = (country: string) => new URL(publicPageUrl({ slug: "jane-doe", country })).pathname;

describe("publicPageUrl", () => {
	it("is the page of the practitioner's own market, in that market's language", () => {
		expect(path("FR")).toBe("/fr/praticien/jane-doe");
		expect(path("AT")).toMatch(/^\/at\/.+\/jane-doe$/);
		expect(path("GB")).toMatch(/^\/gb\/.+\/jane-doe$/);
	});
});
