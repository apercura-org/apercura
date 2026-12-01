import { cyprus, germany, ireland, switzerland } from "@apercura/core/country";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { asOfDate, datedSources, sourceDatesLine } from "./source-dates";

const translator = (locale: "en" | "el-CY" | "en-IE" | "de" | "de-CH") =>
	createTranslator({ locale, messages: messagesFor(locale), namespace: "Institutional" });

describe("source dates", () => {
	it("prints a date at its own precision", () => {
		expect(asOfDate("2018-03", "en")).toBe("March 2018");
		expect(asOfDate("2023", "en")).toBe("2023");
		expect(asOfDate("2018-03-13", "en-GB")).toBe("13 March 2018");
	});

	it("dates Cyprus's lists: the pharmacies' 2024–2025 edition, the state lists of March 2018", () => {
		expect(datedSources(cyprus.registries).map((source) => source.id)).toEqual([
			"cy-farmakeia",
			"cy-nosokomeia",
			"cy-kentra-ygeias",
		]);
		const line = sourceDatesLine(translator("el-CY"), "el-CY", cyprus.registries);
		expect(line).toContain("έκδοση 2024–2025");
		expect(line).toContain("2018");
		// The two state lists share their date, named together.
		expect(line?.split("; ")).toHaveLength(2);
	});

	it("dates Ireland's HSE layers to March 2020, and nothing else", () => {
		expect(sourceDatesLine(translator("en-IE"), "en-IE", ireland.registries)).toBe(
			"Hospitals – HSE Ireland (Health Atlas, March 2020) and Health Centres – HSE Ireland (Health Atlas, March 2020): as of March 2020",
		);
	});

	it("says nothing for sources kept current, or not imported", () => {
		expect(sourceDatesLine(translator("en"), "en", [])).toBeNull();
		expect(sourceDatesLine(translator("en"), "en", cyprus.registries, ["cy-tk"])).toBeNull();
	});

	it("dates Germany's directory of hospitals and the FOPH's figures to their own day, not the import's (#287)", () => {
		const de = sourceDatesLine(translator("de"), "de", germany.registries, ["de-destatis-khv"]);
		expect(de).toContain("31. Dezember 2024");
		// A pharmacy's page draws on its Land's list alone, which is kept current.
		expect(sourceDatesLine(translator("de"), "de", germany.registries, ["de-apo-th"])).toBeNull();
		const ch = sourceDatesLine(translator("de-CH"), "de-CH", switzerland.registries, [
			"ch-bag-kzp",
		]);
		expect(ch).toContain("2023");
	});
});
