import { describe, expect, it } from "vitest";
import {
	geonamesExtract,
	HR_FIXTURE_PLACES_DATE,
	postcodesFile,
} from "../../../fixtures/generate-hr";
import {
	compoundAdjectives,
	countyOf,
	type HrLabelContext,
	hospitalName,
	pharmacyBrand,
	pharmacyUnitNames,
	practiceName,
	streetOfLine,
	withoutActivity,
} from "./labels";
import { HrLocatorIndex } from "./locate";
import { caseLabel } from "./names";
import { buildHrLocator } from "./places";

// Every name below is a real one, as HZZO's lists of 3 November 2026 (doctors) and of
// 28 September 2023 (pharmacies) and 22 December 2025 (hospitals) write it (#350).

const PLACES: Record<string, string> = {
	"D.Miholjac": "Donji Miholjac",
	"Sl.Brod": "Slavonski Brod",
	"N.Gradiška": "Nova Gradiška",
	"sv. Nedelja": "Sveta Nedelja",
};
const proper = new Map<string, string | null>([
	["toplice", "Toplice"],
	["bibinje", "Bibinje"],
	["koprivnica", "Koprivnica"],
	// A village whose name folds as a first name does: never a person's spelling.
	["milica", "Milića"],
]);
const context: HrLabelContext = { proper, expandPlace: (text) => PLACES[text] ?? null };
const practice = (raw: string) => practiceName(raw, context, (text) => caseLabel(text, proper));

describe("hospitals' names (H8)", () => {
	it("writes the words the directory capitalises in small letters, proper names kept", () => {
		expect(hospitalName("Klinika za Dječje Bolesti Zagreb", context)).toBe(
			"Klinika za dječje bolesti Zagreb",
		);
		expect(hospitalName("Klinika za Infektivne Bolesti dr. Fran Mihaljević", context)).toBe(
			"Klinika za infektivne bolesti dr. Fran Mihaljević",
		);
		expect(hospitalName("Klinika za Psihijatriju Vrapče", context)).toBe(
			"Klinika za psihijatriju Vrapče",
		);
		expect(hospitalName("Opća i Veteranska bolnica Hrvatski Ponos Knin", context)).toBe(
			"Opća i veteranska bolnica Hrvatski ponos Knin",
		);
		expect(hospitalName("Psihijatrijska bolnica za Djecu i Mladež", context)).toBe(
			"Psihijatrijska bolnica za djecu i mladež",
		);
		expect(hospitalName("Opća bolnica i bolnica Branitelja Domovinskog Rata Ogulin", context)).toBe(
			"Opća bolnica i bolnica branitelja Domovinskog rata Ogulin",
		);
		expect(hospitalName("Klinički bolnički centar Sestre Milosrdnice", context)).toBe(
			"Klinički bolnički centar Sestre milosrdnice",
		);
		// Proper names stay as they are: a saint, a spa town, a place.
		expect(hospitalName("Klinička bolnica Sveti Duh", context)).toBe("Klinička bolnica Sveti Duh");
		expect(
			hospitalName("Specijalna bolnica za Medicinsku Rehabilitaciju Krapinske Toplice", context),
		).toBe("Specijalna bolnica za medicinsku rehabilitaciju Krapinske Toplice");
		expect(hospitalName("Opća bolnica Šibensko-Kninske županije", context)).toBe(
			"Opća bolnica Šibensko-kninske županije",
		);
	});

	it("cases the words written in capitals, a quoted name's first word capitalised", () => {
		expect(hospitalName("NAFTALAN, specijalna bolnica za medicinsku rehabilitaciju", context)).toBe(
			"Naftalan, specijalna bolnica za medicinsku rehabilitaciju",
		);
		expect(
			hospitalName(
				'Bolnica za ortopediju i rehabilitaciju "PRIM. DR. MARTIN HORVAT" Rovinj',
				context,
			),
		).toBe('Bolnica za ortopediju i rehabilitaciju "Prim. dr. Martin Horvat" Rovinj');
		expect(
			hospitalName(
				"MAGDALENA - klinika za kardiovaskularne bolesti Medicinskog fakulteta Sveučilišta J.J. Strossmayera u Osijeku",
				context,
			),
		).toBe(
			"Magdalena - klinika za kardiovaskularne bolesti Medicinskog fakulteta Sveučilišta J.J. Strossmayera u Osijeku",
		);
		// The directory's own capitals (22 December 2025), cased word by word, then in sentence case.
		expect(hospitalName("KLINIKA ZA DJEČJE BOLESTI ZAGREB", context)).toBe(
			"Klinika za dječje bolesti Zagreb",
		);
		expect(hospitalName("KLINIKA ZA INFEKTIVNE BOLESTI DR. FRAN MIHALJEVIĆ", context)).toBe(
			"Klinika za infektivne bolesti dr. Fran Mihaljević",
		);
		expect(hospitalName("KLINIČKI BOLNIČKI CENTAR SESTRE MILOSRDNICE", context)).toBe(
			"Klinički bolnički centar Sestre milosrdnice",
		);
		expect(hospitalName("KLINIČKI BOLNIČKI CENTAR SPLIT", context)).toBe(
			"Klinički bolnički centar Split",
		);
	});

	it("lowers a county's compound adjective, never a double surname", () => {
		expect(compoundAdjectives("Primorsko-Goranske županije")).toBe("Primorsko-goranske županije");
		expect(compoundAdjectives("Splitsko - dalmatinske županije")).toBe(
			"Splitsko-dalmatinske županije",
		);
		expect(compoundAdjectives("Lidija Bračko-Lukač")).toBe("Lidija Bračko-Lukač");
	});
});

describe("pharmacies' names (H5)", () => {
	it("drops the legal form, the quotes and the pharmacists' degrees, and cases capitals", () => {
		expect(pharmacyBrand("FARMACIA zdravstvena ustanova za ljekarničku djelatnost", context)).toBe(
			"Farmacia",
		);
		expect(pharmacyBrand('Ljekarne "JOUKHADAR"', context)).toBe("Ljekarne Joukhadar");
		expect(pharmacyBrand('Ljekarne "VAŠE ZDRAVLJE"', context)).toBe("Ljekarne Vaše zdravlje");
		expect(pharmacyBrand('Ljekarne "MANDIS PHARM"', context)).toBe("Ljekarne Mandis Pharm");
		expect(pharmacyBrand('Zdravstvena ustanova Ljekarna "Jadran"', context)).toBe(
			"Ljekarna Jadran",
		);
		expect(pharmacyBrand('Zdravstvena ustanova "Ljekarne Tripolski"', context)).toBe(
			"Ljekarne Tripolski",
		);
		expect(pharmacyBrand('Ljekarnička ustanova Ljekarne "Rajić"', context)).toBe("Ljekarne Rajić");
		expect(pharmacyBrand("Zdravstvena ustanova Ljekarne TOMAS", context)).toBe("Ljekarne Tomas");
		expect(pharmacyBrand('Ljekarna "Bjelovar" Bjelovar', context)).toBe("Ljekarna Bjelovar");
		expect(pharmacyBrand("Ljekarna KOPRIVNICA", context)).toBe("Ljekarna Koprivnica");
		expect(pharmacyBrand("Gradska Ljekarna Zagreb", context)).toBe("Gradska ljekarna Zagreb");
		expect(pharmacyBrand("Primjer d.o.o.", context)).toBe("Primjer");
		expect(
			pharmacyBrand(
				'"Ljekarne Srce - Ljekarne Osječko-baranjske županije" - Ljekarne Srce',
				context,
			),
		).toBe("Ljekarne Srce");
		expect(
			pharmacyBrand("Ljekarna MILANKA IVANDIĆ, mag.pharm. I ANA IVANDIĆ, mag.pharm.", context),
		).toBe("Ljekarna Milanka Ivandić i Ana Ivandić");
		// A first name is never written as the village it folds like.
		expect(pharmacyBrand("Ljekarna MILICA ŽUŽIĆ, dipl.inž.pharm.", context)).toBe(
			"Ljekarna Milica Žužić",
		);
		expect(pharmacyBrand("Privatna ljekarna Jasmina Dumančić Tišma, mag.pharm.", context)).toBe(
			"Ljekarna Jasmina Dumančić Tišma",
		);
	});

	it("corrects the list's misspelt noun and writes a health centre in full", () => {
		expect(pharmacyBrand("Ljakrne PRIMA FARMACIA", context)).toBe("Ljekarne Prima Farmacia");
		expect(pharmacyBrand("Ljekrne Pučko", context)).toBe("Ljekarne Pučko");
		expect(pharmacyBrand("DZ Gospić", context)).toBe("Dom zdravlja Gospić");
		expect(pharmacyBrand("Ljekarna DZ Zagreb - Zapad", context)).toBe(
			"Ljekarna Doma zdravlja Zagreb – Zapad",
		);
	});

	it("adds a brand's street when it has several pharmacies, its number when they share it", () => {
		const unit = (key: string, brand: string, line: string, town: string) => ({
			key,
			brand,
			line,
			town,
		});
		const names = pharmacyUnitNames([
			unit("a", "Ljekarne Prima Pharme", "Avenija Dubrava 49", "Zagreb"),
			unit("b", "Ljekarne Prima Pharme", "Bistranska 1a", "Bistra"),
			// One address in two towns: the town tells them apart.
			unit("g", "Ljekarne Prima Pharme", "Matije Gupca 1", "Koška"),
			unit("h", "Ljekarne Prima Pharme", "Matije Gupca 1", "Osijek"),
			unit("c", "Farmacia", "Ilica 1", "Zagreb"),
			unit("d", "Farmacia", "Ilica 222", "Zagreb"),
			unit("e", "Farmacia", "Vugrovec, A. Šeneo 25/a", "Sesvete"),
			unit("f", "Ljekarna Zubović", "Ulica grada Vukovara 2", "Zagreb"),
		]);
		expect(Object.fromEntries(names)).toEqual({
			a: "Ljekarne Prima Pharme, Avenija Dubrava",
			b: "Ljekarne Prima Pharme, Bistranska",
			g: "Ljekarne Prima Pharme, Matije Gupca 1, Koška",
			h: "Ljekarne Prima Pharme, Matije Gupca 1, Osijek",
			c: "Farmacia, Ilica 1",
			d: "Farmacia, Ilica 222",
			e: "Farmacia, Vugrovec, A. Šeneo",
			f: "Ljekarna Zubović",
		});
		expect(streetOfLine("Ogledna ulica bb")).toBe("Ogledna ulica");
		expect(streetOfLine("Trg slobode 7")).toBe("Trg slobode");
	});
});

describe("doctors' practices' names (H6)", () => {
	it("writes a health centre's practice as the health centre and its location", () => {
		expect(practice("O.DZ Zagreb-centar lok.Medveščak-om.")).toBe(
			"Dom zdravlja Zagreb – Centar, Medveščak",
		);
		expect(practice("O.DZ Ogulin lok.Josipdol-stom.")).toBe("Dom zdravlja Ogulin, Josipdol");
		expect(practice("O.DZ Zagreb-Zapad-stom.")).toBe("Dom zdravlja Zagreb – Zapad");
		expect(practice("O.DZ Zag.žup. lok.Jastrebarsko-opća")).toBe(
			"Dom zdravlja Zagrebačke županije, Jastrebarsko",
		);
		expect(practice("O.DZ Bjel.-Bilog.žup. lok.Bulinac-stom.")).toBe(
			"Dom zdravlja Bjelovarsko-bilogorske županije, Bulinac",
		);
		expect(practice("O.DZ Osječko-baranjske žup.lok.D.Miholjac-om.")).toBe(
			"Dom zdravlja Osječko-baranjske županije, Donji Miholjac",
		);
		expect(practice("O.DZ Sl.Brod lok.Gornja Vrba-om.")).toBe(
			"Dom zdravlja Slavonski Brod, Gornja Vrba",
		);
		expect(practice("O.DZ N.Gradiška lok.N.Gradiška-stom.")).toBe("Dom zdravlja Nova Gradiška");
		expect(practice("O.DZ Istarski dz lok.Fažana -stom.")).toBe("Istarski domovi zdravlja, Fažana");
		expect(
			practice(
				"Ordinacija DZ Splitsko - dalmatinske županije, Baška Voda- opća/obiteljska medicina",
			),
		).toBe("Dom zdravlja Splitsko-dalmatinske županije, Baška Voda");
		expect(
			practice("O. DZ Zagrebačke županije na lokaciji DZ Jastrebarsko - obiteljska medicina"),
		).toBe("Dom zdravlja Zagrebačke županije, Jastrebarsko");
		expect(practice("O. DOM ZDRAVLA ZAGREBAČKE ŽUPANIJE lok. sv. Nedelja - OM.")).toBe(
			"Dom zdravlja Zagrebačke županije, Sveta Nedelja",
		);
		expect(
			practice("Ordinacija Doma zdravlja Zadarske županije na lokaciji BIBINJE - opće medicine"),
		).toBe("Dom zdravlja Zadarske županije, Bibinje");
		expect(practice("O.DZVSŽ lok.Nuštar-om")).toBe(
			"Dom zdravlja Vukovarsko-srijemske županije, Nuštar",
		);
	});

	it("writes a private practice as the doctor's, title first, the order of a title after kept", () => {
		expect(practice("P.O.Čigoja-Šibarić dr.Bosiljka - opća med.")).toBe(
			"Privatna ordinacija dr. Bosiljka Čigoja-Šibarić",
		);
		expect(practice("P.O.Kolega univ.mag.dent.Zrinka - stomatolog")).toBe(
			"Privatna ordinacija univ. mag. dent. Zrinka Kolega",
		);
		expect(practice("P.O.Boljat dr Mia - opća med.")).toBe("Privatna ordinacija dr. Mia Boljat");
		expect(practice("P.O Josip Orešković - stom.")).toBe("Privatna ordinacija Josip Orešković");
		expect(practice("P.O. Ana Vuković, dr. med. dent")).toBe(
			"Privatna ordinacija Ana Vuković, dr. med. dent.",
		);
		expect(practice("p.o. dentalne med. Ivana Zurak, dr. med. dent.")).toBe(
			"Privatna ordinacija dentalne medicine Ivana Zurak, dr. med. dent.",
		);
		expect(practice("P.o.zubić dr.ivana - Stomatolog")).toBe("Privatna ordinacija dr. Ivana Zubić");
		expect(practice("P.O.Pahović-Košeto dr.Vera opća med.")).toBe(
			"Privatna ordinacija dr. Vera Pahović-Košeto",
		);
	});

	it("writes a practice in a health institution as the institution", () => {
		expect(practice("O.u ust.za zdrav.skrb Prim.gordana Štajminger -om.")).toBe(
			"Ustanova za zdravstvenu skrb prim. Gordana Štajminger",
		);
		expect(practice("O.UST.ZA ZDR.SKRB JANJA ĆORUŠIĆ - opća med.")).toBe(
			"Ustanova za zdravstvenu skrb Janja Ćorušić",
		);
		expect(practice("O.u ust.DENTAL CENTAR DADIĆ -stom.")).toBe("Dental centar Dadić");
		expect(practice("O. u ust.za.zdrav.skrb DR.HELGA DENTAL I -stom.")).toBe(
			"Ustanova za zdravstvenu skrb dr. Helga Dental I",
		);
	});

	it("leaves a name it does not read as the lists' streets are cased", () => {
		expect(practice("Ordinacija dentalne medicine Igor Vrančić, dr.med.")).toBe(
			"Ordinacija dentalne medicine Igor Vrančić, dr.med.",
		);
		expect(practice("ORDINACIJA OPĆE MEDICINE KRISTIAN NENADIĆ, dr.med.")).toBe(
			"Ordinacija opće medicine Kristian Nenadić, dr.med.",
		);
		expect(practice("O.CENT.ZA OPĆU/OBITELJSKU MED.DR.ENGERINI - opća medicina")).toBe(
			"O.CENT.ZA OPĆU/OBITELJSKU MED.DR.ENGERINI - opća medicina",
		);
	});

	it("reads the activity a name ends with and the county it abbreviates", () => {
		expect(withoutActivity("Zagreb-Zapad gin.")).toBe("Zagreb-Zapad");
		expect(withoutActivity("Čigoja-Šibarić dr.Bosiljka - opća med.")).toBe(
			"Čigoja-Šibarić dr.Bosiljka",
		);
		// A title's last abbreviation is no activity.
		expect(withoutActivity("Ana Vuković, dr. med. dent")).toBe("Ana Vuković, dr. med. dent");
		expect(countyOf("Prim.-Goranske.žup.")).toBe("Primorsko-goranske županije");
		expect(countyOf("Krap.-zag.ž.")).toBe("Krapinsko-zagorske županije");
		expect(countyOf("BBŽ")).toBe("Bjelovarsko-bilogorske županije");
		expect(countyOf("Zagreb-Istok")).toBeNull();
	});
});

describe("the places a list abbreviates", () => {
	it("expands an abbreviated town to the one place of that name, a town or municipality first", () => {
		const index = new HrLocatorIndex(
			buildHrLocator({
				date: HR_FIXTURE_PLACES_DATE,
				geonames: geonamesExtract(),
				postcodes: postcodesFile(),
			}),
		);
		expect(index.expandPlace("V. Zdenci")).toBe("Veliki Zdenci");
		expect(index.expandPlace("G.Polje")).toBe("Grubišno Polje");
		expect(index.expandPlace("V.Gorica")).toBe("Velika Gorica");
		expect(index.expandPlace("X. Zdenci")).toBeNull();
		expect(index.expandPlace("Zdenci")).toBeNull();
	});
});
