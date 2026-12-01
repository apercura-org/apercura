import { describe, expect, it } from "vitest";
import { transliterateCyrillic } from "./slugify";

describe("Cyrillic in Latin letters", () => {
	it("writes words as directory.cyrillic_latin (0040) does", () => {
		const cases: [string, string][] = [
			["Нарва", "narva"],
			["Рига", "riga"],
			["Вильнюс", "vilnyus"],
			["больница", "bolnitsa"],
			["семейный врач", "semeinyi vrach"],
			["приёмный покой", "priyomnyi pokoi"],
			["ЩУКА", "shchuka"],
			["объезд", "obezd"],
			["Київ", "kiyiv"],
		];
		for (const [cyrillic, latin] of cases)
			expect(transliterateCyrillic(cyrillic), cyrillic).toBe(latin);
	});

	it("leaves other letters as they are, lowercased", () => {
		expect(transliterateCyrillic("Rīga, Ülase tn 16")).toBe("rīga, ülase tn 16");
		expect(transliterateCyrillic("Аптека Tallinn")).toBe("apteka tallinn");
	});
});
