import { dutyWindow } from "@apercura/core/duty";
import { describe, expect, it } from "vitest";
import {
	castellonDutyJson,
	ES_DUTY_PERSON,
	ES_MADRID_DUTY,
	ES_NAVARRA_DUTY,
	madridDutyCsv,
	madridPharmaciesCsv,
	navarraDutyCsv,
	navarraPharmaciesZip,
	zaragozaDutyJson,
} from "../../fixtures/generate-es";
import {
	buildEsDutyPlaceIndex,
	esDutyDate,
	esDutyHoursText,
	esDutyName,
	esDutyPhone,
	esDutySlot,
	esDutyStreet,
	esDutyStreetKey,
	esTownKeys,
	placeEsDutyTown,
} from "./es";
import {
	ES_CASTELLON_DUTY_TOWNS,
	normalizeEsCastellonDuty,
	readEsCastellonDutyFile,
} from "./es-castellon";
import {
	esMadridDutyHours,
	esMadridDutyUrls,
	esMadridDutyYears,
	normalizeEsMadridDuty,
	readEsMadridDutyFile,
	readEsMadridPharmacyCodes,
} from "./es-madrid";
import {
	ES_NAVARRA_DUTY_TOWNS,
	esNavarraDutyUrl,
	normalizeEsNavarraDuty,
	readEsNavarraDutyFile,
	readEsNavarraPharmacyTowns,
} from "./es-navarra";
import {
	esZaragozaDutyUrl,
	normalizeEsZaragozaDuty,
	readEsZaragozaDutyAnswer,
	windowDays,
} from "./es-zaragoza";
import { replacedRange } from "./run-duty";
import type { DutyRecord } from "./types";

/** 14 December 2026 in Madrid: the window runs from the 13th to the 28th. */
const WINDOW = dutyWindow(Date.parse("2026-12-14T10:00:00Z"), "Europe/Madrid");
const iso = (at: number) => new Date(at).toISOString();
const json = (value: unknown) => Buffer.from(JSON.stringify(value));

describe("Spain's rotas: streets", () => {
	it("keys a rota's street and a page's address alike", () => {
		expect(esDutyStreetKey("CL BLANCA DE CASTILLA,  11")).toBe("BLANCA CASTILLA|11");
		expect(esDutyStreetKey("Calle de Blanca de Castilla, 11")).toBe("BLANCA CASTILLA|11");
		expect(esDutyStreetKey("Avda. Salvador Allende, 5-7")).toBe(
			esDutyStreetKey("Avenida Salvador Allende, 5"),
		);
		expect(esDutyStreetKey("Calle SAN LUIS, Nº 2 BAJO A 6-7")).toBe(
			esDutyStreetKey("Calle San Luis, 2"),
		);
		expect(esDutyStreetKey("Pl Santiago, 55")).toBe(esDutyStreetKey("Plaza Santiago, 55"));
		// No number after the comma: the first number of the street.
		expect(esDutyStreetKey("Avenida Puente del Pilar 31, local 6")).toBe(
			esDutyStreetKey("Avenida Puente del Pilar, 31"),
		);
		expect(esDutyStreetKey("Avenida Alcalde Sainz de Varanda nº 26")).toBe(
			esDutyStreetKey("Avenida Alcalde Sainz de Varanda, 26"),
		);
		// Without a number, an address is never compared.
		expect(esDutyStreetKey("Calle Mayor, S/N")).toBe("");
		expect(esDutyStreetKey("AEROPUERTO BARAJAS TERMINAL 1")).not.toBe("");
	});

	it("spells out an abbreviated type of way and title-cases capitals", () => {
		expect(esDutyStreet("CL BLANCA DE CASTILLA,  11")).toBe("Calle Blanca de Castilla, 11");
		expect(esDutyStreet("AV DE LA PRUEBA, 15")).toBe("Avenida de la Prueba, 15");
		expect(esDutyStreet("C/ Las Eras, 15")).toBe("Calle las Eras, 15");
		expect(esDutyStreet("  ")).toBeNull();
		expect(esDutyName("Calle Ejemplo, 7", "Castellón")).toBe("Farmacia Calle Ejemplo 7, Castellón");
	});

	it("keeps a pharmacy's line, never a mobile number", () => {
		expect(esDutyPhone("976 55 29 07")).toEqual({ phone: "+34976552907", left: null });
		expect(esDutyPhone("600000000")).toEqual({ phone: null, left: "mobile" });
		expect(esDutyPhone("976990001 / 976990002")).toEqual({ phone: "+34976990001", left: null });
		expect(esDutyPhone("976990001-976990002")).toEqual({ phone: "+34976990001", left: null });
		expect(esDutyPhone("12")).toEqual({ phone: null, left: "invalid" });
		expect(esDutyPhone("")).toEqual({ phone: null, left: null });
	});

	it("reads the dates the rotas write", () => {
		expect(esDutyDate("07/12/2026")).toBe("2026-12-07");
		expect(esDutyDate("2026-12-12T00:00:00")).toBe("2026-12-12");
		expect(esDutyDate("31/02/2026")).toBeNull();
		expect(esDutyDate("mañana")).toBeNull();
	});
});

describe("Spain's rotas: hours", () => {
	it("reads every period of a sentence, an end the next day when it says so", () => {
		const day = "2026-12-14";
		expect(esDutyHoursText("Abiertas de 9:15 h. a 9:15 h. del día siguiente", day)).toEqual([
			{ start: 555, end: 555 + 1440 },
		]);
		expect(
			esDutyHoursText("Abiertas de 9:15 h. a 13:45 h. y de 17:00 h. a 21:30 h. noche", day),
		).toEqual([
			{ start: 555, end: 825 },
			{ start: 1020, end: 1290 },
		]);
		expect(esDutyHoursText("De 9 mañana a 22:00 h.", day)).toEqual([{ start: 540, end: 1320 }]);
		expect(esDutyHoursText("De 21:00 h a 9:00 h. del  día siguiente.", day)).toEqual([
			{ start: 1260, end: 540 + 1440 },
		]);
		expect(esDutyHoursText("De 10 a 10 del día siguiente", day)).toEqual([
			{ start: 600, end: 600 + 1440 },
		]);
		expect(esDutyHoursText("Según cartel", day)).toEqual([]);
	});

	it("takes a month's own hours in brackets in that month only", () => {
		const text =
			"Además de las Farmacias que figuran en el cartel de _x000d_\nServicio de Urgencia del día de hoy, de 9:30 a 13:30 horas _x000d_\n(en Junio de 9:15 a 13:45 horas), _x000d_\ntambién se encuentran de Servicio las siguientes:";
		expect(esDutyHoursText(text, "2026-12-19")).toEqual([{ start: 570, end: 810 }]);
		expect(esDutyHoursText(text, "2026-06-20")).toEqual([{ start: 555, end: 825 }]);
	});

	it("makes slots in Madrid's time, the kind by the day and the evening", () => {
		const day = esDutySlot("2026-12-14", 570, 1380);
		expect(day && iso(day.startsAt)).toBe("2026-12-14T08:30:00.000Z");
		expect(day?.kind).toBe("night");
		expect(esDutySlot("2026-12-14", 555, 825)?.kind).toBe("day");
		expect(esDutySlot("2026-12-19", 555, 825)?.kind).toBe("weekend");
		// 09:30 to 09:30: 24 hours.
		const full = esDutySlot("2026-12-14", 570, 570);
		expect(full && (full.endsAt - full.startsAt) / 3_600_000).toBe(24);
		// Summer time: UTC+2.
		const july = esDutySlot("2026-07-01", 540, 1260);
		expect(july && iso(july.startsAt)).toBe("2026-07-01T07:00:00.000Z");
		expect(esDutySlot("2026-12-14", 1500, 1600)).toBeNull();
	});

	it("reads Madrid's hours", () => {
		expect(esMadridDutyHours("SERVICIO DIURNO (09:30-23:00 H)")).toEqual({ start: 570, end: 1380 });
		expect(esMadridDutyHours("SERVICIO 24 HORAS (09:30-09:30 H DÍA SIGUIENTE)")).toEqual({
			start: 570,
			end: 570,
		});
		expect(esMadridDutyHours("SERVICIO DIURNO")).toBeNull();
	});
});

describe("Spain's rotas: towns", () => {
	const index = buildEsDutyPlaceIndex([
		{ id: 1, code: "31201", name: "Pamplona/Iruña", province: "31" },
		{ id: 2, code: "31023", name: "Aranguren", province: "31" },
		{ id: 3, code: "12005", name: "l'Alcora", province: "12" },
		{ id: 4, code: "12040", name: "Castelló de la Plana/Castellón de la Plana", province: "12" },
		{ id: 5, code: "12128", name: "Vilafamés", province: "12" },
		{ id: 6, code: "31900", name: "Villa Ficticia", province: "31" },
		{ id: 7, code: "31901", name: "Villa Ficticia", province: "31" },
	]);

	it("knows a municipality by its whole name or one of its pair", () => {
		expect(esTownKeys("Pamplona / Iruña")).toEqual(["PAMPLONA IRUNA", "PAMPLONA", "IRUNA"]);
		expect(placeEsDutyTown("Pamplona / Iruña", "31", index)).toBe(1);
		expect(placeEsDutyTown("Iruña", "31", index)).toBe(1);
		expect(placeEsDutyTown("Alcora (l')", "12", index)).toBe(3);
	});

	it("places a council or a Castilian name by its alias, never guesses", () => {
		expect(placeEsDutyTown("Mutilva", "31", index, ES_NAVARRA_DUTY_TOWNS)).toBe(2);
		expect(placeEsDutyTown("Mutilva / Mutiloa", "31", index, ES_NAVARRA_DUTY_TOWNS)).toBe(2);
		expect(placeEsDutyTown("Castellón", "12", index, ES_CASTELLON_DUTY_TOWNS)).toBe(4);
		expect(placeEsDutyTown("Grao de Castellón", "12", index, ES_CASTELLON_DUTY_TOWNS)).toBe(4);
		expect(placeEsDutyTown("Villafamés", "12", index, ES_CASTELLON_DUTY_TOWNS)).toBe(5);
		expect(placeEsDutyTown("Mutilva", "31", index)).toBeNull();
		// Two municipalities of the name: none.
		expect(placeEsDutyTown("Villa Ficticia", "31", index)).toBeNull();
		expect(placeEsDutyTown("Pamplona", "12", index)).toBeNull();
		expect(placeEsDutyTown(null, "31", index)).toBeNull();
	});
});

describe("Madrid's rota", () => {
	const records = (): DutyRecord[] => [
		...readEsMadridDutyFile("madrid-2026", Buffer.from(madridDutyCsv())),
		...readEsMadridPharmacyCodes(Buffer.from(madridPharmaciesCsv())),
	];

	it("finds each year's file in the dataset's description", () => {
		const ckan = {
			result: {
				resources: [
					{
						format: "CSV",
						description: "Farmacias de guardia 2026",
						url: "a",
						created: "2026-01-01",
					},
					{
						format: "CSV",
						description: "Farmacias de guardia 2026",
						url: "b",
						created: "2026-01-01",
						last_modified: "2026-12-01",
					},
					{ format: "XLSX", description: "Farmacias de guardia 2027", url: "c" },
					{ format: "CSV", description: "Farmacias de guardia 2027", url: "d" },
					{ format: "CSV", description: "Descripción del conjunto", url: "e" },
				],
			},
		};
		expect([...esMadridDutyUrls(ckan)]).toEqual([
			[2026, "b"],
			[2027, "d"],
		]);
		expect(esMadridDutyYears(WINDOW)).toEqual({ years: [2026], today: 2026 });
		const newYear = dutyWindow(Date.parse("2026-12-30T10:00:00Z"), "Europe/Madrid");
		expect(esMadridDutyYears(newYear)).toEqual({ years: [2026, 2027], today: 2026 });
	});

	it("reads the columns read only, never the district", () => {
		const [first] = readEsMadridDutyFile("madrid-2026", Buffer.from(madridDutyCsv()));
		expect(Object.keys(first?.fields ?? {}).sort()).toEqual(
			["date", "hours", "number", "phone", "street", "town"].sort(),
		);
		expect(JSON.stringify(first)).not.toContain("BARRIO");
		expect(() => readEsMadridDutyFile("madrid-2026", Buffer.from("a;b\n1;2\n"))).toThrow(
			/rota of pharmacies on duty/,
		);
	});

	it("reads the Comunidad's list for its numbers and codes, never its holders", () => {
		const list = readEsMadridPharmacyCodes(Buffer.from(madridPharmaciesCsv()));
		expect(list.map((record) => record.fields)).toEqual([
			{ soe: ES_MADRID_DUTY.anchorNumber, ccn: ES_MADRID_DUTY.anchor },
		]);
		expect(JSON.stringify(list)).not.toContain("TITULAR");
	});

	it("gives the anchor its national code, the others none", () => {
		const normalized = normalizeEsMadridDuty({ records: records() }, WINDOW);
		expect(normalized.quarantined).toEqual([]);
		expect(normalized.slots).toHaveLength(40);
		expect(normalized.counters).toMatchObject({ withCode: 16, withoutCode: 24, mobilePhones: 16 });
		const anchor = normalized.slots.find((slot) => slot.sourceKey === ES_MADRID_DUTY.anchorNumber);
		expect(anchor).toMatchObject({
			officialId: ES_MADRID_DUTY.anchor,
			street: "Paseo Prueba Supuesto, 4",
			town: "Madrid",
			name: "Farmacia Paseo Prueba Supuesto 4, Madrid",
			phone: "+34910000003",
		});
		const other = normalized.slots.find(
			(slot) => slot.sourceKey === ES_MADRID_DUTY.byAddressNumber,
		);
		expect(other?.officialId).toBeNull();
		expect(other?.street).toBe("Avenida de la Prueba, 15 Lc 2");
		expect(esDutyStreetKey(other?.street ?? "")).toBe(esDutyStreetKey("Avenida de la Prueba, 15"));
	});

	it("quarantines a row without hours or number", () => {
		const bad = (fields: Record<string, string>): DutyRecord => ({
			file: "madrid-2026",
			lineNo: 2,
			fields: {
				town: "MADRID",
				date: "14/12/2026",
				number: "5",
				street: "CL EJEMPLO, 1",
				hours: "SERVICIO DIURNO (09:30-23:00 H)",
				phone: "",
				...fields,
			},
		});
		const normalized = normalizeEsMadridDuty(
			{ records: [bad({ hours: "SERVICIO" }), bad({ number: "" }), bad({ date: "" })] },
			WINDOW,
		);
		expect(normalized.quarantined.map((item) => item.reason)).toEqual([
			"no hours",
			"no pharmacy number",
			"no date",
		]);
	});
});

describe("Navarra's rota", () => {
	const records = (): DutyRecord[] => [
		...readEsNavarraDutyFile(Buffer.from(navarraDutyCsv())),
		...readEsNavarraPharmacyTowns(navarraPharmaciesZip()),
	];

	it("finds the CSV file in the dataset's description", () => {
		expect(
			esNavarraDutyUrl({
				result: {
					resources: [
						{ format: "JSON", url: "a" },
						{ format: "csv", url: "b" },
					],
				},
			}),
		).toBe("b");
		expect(esNavarraDutyUrl({})).toBeNull();
	});

	it("never reads the pharmacist's column", () => {
		const read = readEsNavarraDutyFile(Buffer.from(navarraDutyCsv()));
		expect(JSON.stringify(read)).not.toContain(ES_DUTY_PERSON);
		expect(Object.keys(read[0]?.fields ?? {})).not.toContain("farmacia");
		const list = readEsNavarraPharmacyTowns(navarraPharmaciesZip());
		expect(list.map((record) => record.fields)).toEqual([
			{ code: ES_NAVARRA_DUTY.listed, municipality: "201" },
		]);
		expect(JSON.stringify(list)).not.toContain("TITULAR");
	});

	it("places a listed pharmacy by SITNA's municipality, the others by their town", () => {
		const normalized = normalizeEsNavarraDuty({ records: records() }, WINDOW);
		expect(normalized.quarantined).toEqual([]);
		// 13 to 20 December, three a day; the pharmacy in a town nowhere is on the 7th.
		expect(normalized.slots).toHaveLength(24);
		expect(normalized.skipped["outside the window"]).toBe(19);
		const listed = normalized.slots.filter((slot) => slot.sourceKey === ES_NAVARRA_DUTY.listed);
		expect(new Set(listed.map((slot) => slot.placeCode))).toEqual(new Set(["31201"]));
		const council = normalized.slots.find((slot) => slot.sourceKey === ES_NAVARRA_DUTY.council);
		expect(council?.placeCode).toBeNull();
		expect(council?.town).toBe("Mutilva");
		// 22 to 9: the night, to the next morning.
		const night = listed.find((slot) => iso(slot.startsAt) === "2026-12-14T21:00:00.000Z");
		expect(night && iso(night.endsAt)).toBe("2026-12-15T08:00:00.000Z");
	});
});

describe("Castellón's rota", () => {
	it("reads the fields read only, never the pharmacist or the countdown", () => {
		const read = readEsCastellonDutyFile(json(castellonDutyJson()));
		expect(read).toHaveLength(4);
		expect(Object.keys(read[0]?.fields ?? {}).sort()).toEqual(
			["codpostal", "direccion", "horario", "poblacion", "telefono"].sort(),
		);
		expect(JSON.stringify(read)).not.toContain(ES_DUTY_PERSON);
		expect(() => readEsCastellonDutyFile(json({ records: [] }))).toThrow(/no array/);
		expect(() => readEsCastellonDutyFile(json([{ nombre: "x" }]))).toThrow(/no field/);
	});

	it("makes a slot of each sentence, a sentence without hours quarantined", () => {
		const records = readEsCastellonDutyFile(
			json([
				...castellonDutyJson(),
				{ ...castellonDutyJson()[0], horario: "14/12/2026 Según cartel" },
			]),
		);
		const normalized = normalizeEsCastellonDuty({ records }, WINDOW);
		expect(normalized.slots).toHaveLength(4);
		expect(normalized.quarantined.map((item) => item.reason)).toEqual(["no hours"]);
		const capital = normalized.slots.find((slot) => slot.town === "Castellón");
		expect(capital?.address).toContain("12001");
		expect(capital && (capital.endsAt - capital.startsAt) / 3_600_000).toBe(24);
	});
});

describe("Zaragoza's rota", () => {
	it("asks for a day's four fields, never the title", () => {
		expect(esZaragozaDutyUrl("https://example.invalid/farmacia.json", "2026-12-07")).toBe(
			"https://example.invalid/farmacia.json?tipo=guardia&fecha=07-12-2026&rows=500&fl=id,calle,telefonos,guardia",
		);
		expect(windowDays(WINDOW)).toHaveLength(16);
		expect(windowDays(WINDOW)[0]).toBe("2026-12-13");
	});

	it("reads an answer's fields, never its title; a missing page is an error", () => {
		const read = readEsZaragozaDutyAnswer("2026-12-19", json(zaragozaDutyJson("2026-12-19")));
		expect(read).toHaveLength(3);
		expect(JSON.stringify(read)).not.toContain(ES_DUTY_PERSON);
		expect(() =>
			readEsZaragozaDutyAnswer(
				"2026-12-14",
				json({ ...zaragozaDutyJson("2026-12-14"), totalCount: 9 }),
			),
		).toThrow(/a page is missing/);
		expect(() => readEsZaragozaDutyAnswer("2026-12-14", json({ result: [] }))).toThrow(
			/totalCount/,
		);
	});

	it("makes a slot of each period, the day asked for only", () => {
		const records = [
			...readEsZaragozaDutyAnswer("2026-12-14", json(zaragozaDutyJson("2026-12-14"))),
			...readEsZaragozaDutyAnswer("2026-12-19", json(zaragozaDutyJson("2026-12-19"))),
			// Another day's duty in the 14th's answer.
			...readEsZaragozaDutyAnswer("2026-12-14", json(zaragozaDutyJson("2026-12-15"))).slice(0, 1),
		];
		const normalized = normalizeEsZaragozaDuty({ records }, WINDOW);
		expect(normalized.slots).toHaveLength(7);
		expect(normalized.quarantined.map((item) => item.reason)).toEqual(["not the day asked for"]);
		expect(new Set(normalized.slots.map((slot) => slot.placeCode))).toEqual(new Set(["50297"]));
		const morning = normalized.slots.find((slot) => slot.sourceKey === "99003");
		expect(morning && [iso(morning.startsAt), iso(morning.endsAt)]).toEqual([
			"2026-12-19T08:30:00.000Z",
			"2026-12-19T12:30:00.000Z",
		]);
	});
});

describe("the slots a refresh replaces", () => {
	const row = (at: string) => ({ starts_at: at });

	it("the window, unless the rota gives some days only", () => {
		const madrid = { timeZone: "Europe/Madrid" } as const;
		expect(replacedRange(madrid, WINDOW, [row("2026-12-14T08:30:00.000Z")])).toEqual({
			from: WINDOW.from,
			to: WINDOW.to,
		});
		const days = { ...madrid, replaces: "days" } as const;
		expect(
			replacedRange(days, WINDOW, [
				row("2026-12-19T08:30:00.000Z"),
				row("2026-12-14T23:30:00.000Z"),
			]),
		).toEqual({
			from: Date.parse("2026-12-14T23:00:00Z"),
			to: Date.parse("2026-12-19T23:00:00Z"),
		});
		// Never wider than the window; nothing read, the whole window (the slots guard blocks it).
		expect(replacedRange(days, WINDOW, [row("2026-12-12T23:30:00.000Z")]).from).toBe(WINDOW.from);
		expect(replacedRange(days, WINDOW, [])).toEqual({ from: WINDOW.from, to: WINDOW.to });
	});
});
