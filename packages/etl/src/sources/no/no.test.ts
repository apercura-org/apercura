import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_KEYS, writeNoFixtures } from "../../../fixtures/generate-no";
import { buildNoOptions, parseNoSources } from "../../config";
import { checkNoPlaces, checkNoSource } from "../../guards";
import { readAddressIndex } from "./addresses";
import { parseBrreg } from "./brreg";
import { displayName, displayTown, exclusionOf, namedAfterPerson, streetOf } from "./filters";
import { buildNoPlaceRows, parseNoPlaces } from "./places";
import { addressKey, streetKey } from "./text";

const fixtures = () => {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-no-unit-"));
	writeNoFixtures(dir);
	return dir;
};

const candidate = (name: string, kind: string, ownerForm: string | null = "AS") => ({
	name,
	kind,
	ownerForm,
	auxiliary: false,
	closed: false,
	ownerWindingUp: false,
	hasAddress: true,
});

describe("what the Norwegian import keeps", () => {
	it("keeps places of care and public bodies' units", () => {
		expect(exclusionOf(candidate("EKSEMPEL LEGESENTER AS", "NO_GP"))).toBeNull();
		expect(exclusionOf(candidate("EKSEMPEL TANNLEGESENTER", "NO_DENTAL", "DA"))).toBeNull();
		expect(exclusionOf(candidate("EKSEMPEL ØYEKLINIKK AS", "NO_SPECIALIST"))).toBeNull();
		expect(exclusionOf(candidate("APOTEK 1 EKSEMPEL", "NO_PHARMACY"))).toBeNull();
		// A municipality's or a county's unit needs no care word in its name.
		expect(exclusionOf(candidate("EKSEMPEL KOMMUNE FASTLEGER", "NO_GP", "KOMM"))).toBeNull();
		expect(exclusionOf(candidate("TANNHELSETJENESTEN EKSEMPEL", "NO_DENTAL", "FYLK"))).toBeNull();
		expect(exclusionOf(candidate("EKSEMPEL HF AVD NORD", "NO_HOSPITAL", "SÆR"))).toBeNull();
		expect(exclusionOf(candidate("EKSEMPELHEIMEN", "NO_NURSING_HOME", "ORGL"))).toBeNull();
	});

	it("leaves out people, failing owners, non-care units and unnamed practices", () => {
		expect(exclusionOf(candidate("OLA EKSEMPEL", "NO_GP", "ENK"))).toBe("sole-proprietorship");
		expect(exclusionOf(candidate("EKSEMPEL LEGESENTER", "NO_GP", null))).toBe("owner-unknown");
		expect(
			exclusionOf({ ...candidate("EKSEMPEL SYKEHJEM", "NO_NURSING_HOME"), closed: true }),
		).toBe("closed");
		expect(
			exclusionOf({ ...candidate("EKSEMPEL SYKEHUS", "NO_HOSPITAL"), ownerWindingUp: true }),
		).toBe("winding-up");
		expect(
			exclusionOf({ ...candidate("EKSEMPEL SYKEHUS", "NO_HOSPITAL"), hasAddress: false }),
		).toBe("no-address");
		for (const name of [
			"EKSEMPEL HOLDING AS",
			"EKSEMPEL INVEST AS",
			"EKSEMPEL CONSULTING AS",
			"EKSEMPEL VIKARTJENESTER AS",
			"SYKEHUSINNKJØP HF",
			"EKSEMPEL HF ADMINISTRASJON",
			"EKSEMPEL HF ADM - KONTORTJENESTER",
			"EKSEMPEL AS KONKURSBO",
		]) {
			expect(exclusionOf(candidate(name, "NO_HOSPITAL", "SÆR")), name).toBe("not-a-place-of-care");
		}
		for (const name of [
			"LEGE KARI EKSEMPEL AS",
			"DR. EKSEMPEL AS",
			"ØYELEGE KARI EKSEMPEL AS",
			"KJEVEORTOPED EKSEMPEL AS",
			"EKSEMPEL LEGE AS",
			"TANNLEGENE EKSEMPELSEN OG PRØVE",
			"LEGENE EKSEMPEL",
		]) {
			expect(exclusionOf(candidate(name, "NO_GP")), name).toBe("named-after-a-person");
		}
		expect(exclusionOf(candidate("EKSEMPEL MEDICAL AS", "NO_SPECIALIST"))).toBe(
			"no-place-of-care-in-name",
		);
		expect(exclusionOf(candidate("EKSEMPEL HELSEKOST AS", "NO_PHARMACY"))).toBe("not-a-pharmacy");
	});

	it("leaves out public bodies' kitchens, offices, patient hotels and prison health care", () => {
		for (const [name, kind, form] of [
			["FELLESKJØKKENET I EKSEMPEL KOMMUNE", "NO_NURSING_HOME", "ORGL"],
			["EKSEMPEL KOMMUNE SENTRALKJØKKEN", "NO_NURSING_HOME", "KOMM"],
			["EKSEMPEL SYKEHJEM AVD KJØKKEN", "NO_NURSING_HOME", "ORGL"],
			["HELSE OG OMSORG KJØKKEN OG KANTINE", "NO_NURSING_HOME", "ORGL"],
			["EKSEMPEL KOMMUNALE CATERING", "NO_NURSING_HOME", "KOMM"],
			["EKSEMPEL MATSERVICE", "NO_NURSING_HOME", "KOMM"],
			["EKSEMPEL KOMMUNE TILDELINGSKONTOR", "NO_NURSING_HOME", "ORGL"],
			["EKSEMPEL KOMMUNE BESTILLERKONTOR INSTITUSJON", "NO_NURSING_HOME", "ORGL"],
			["EKSEMPEL KOMMUNE FORVALTNINGSENHETEN", "NO_NURSING_HOME", "KOMM"],
			["EKSEMPEL SYKEHUS HF PASIENTHOTELL NORD", "NO_HOSPITAL", "SÆR"],
			["EKSEMPEL KOMMUNE FENGSELSHELSETJENESTEN", "NO_GP", "ORGL"],
			["EKSEMPEL FENGSEL TANNKLINIKK", "NO_DENTAL", "FYLK"],
		] as const) {
			expect(exclusionOf(candidate(name, kind, form)), name).toBe("not-a-place-of-care");
		}
		// Care places of the same owners stay; so does a company merely named "forvaltning".
		expect(
			exclusionOf(candidate("EKSEMPEL BO- OG SERVICESENTER", "NO_NURSING_HOME", "KOMM")),
		).toBeNull();
		expect(
			exclusionOf(candidate("HELSEKONTOR FORVALTNING AS AVD EKSEMPEL HELSESENTER", "NO_GP")),
		).toBeNull();
	});

	it("leaves out a health trust's administrative, call-centre and research units (#281)", () => {
		// Real names of the register, listed as hospitals until #281.
		for (const name of [
			"FINNMARKSSYKEHUSET HF ADMINISTRATIV ENHET KIRKENES",
			"FINNMARKSSYKEHUSET HF ADMINISTRATIV ENHET ALTA",
			"VESTRE VIKEN HF AMK-SENTRAL",
			"FINNMARKSSYKEHUSET HF AMK FINNMARKSSYKEHUSET (AKUTTMEDISI",
			"UNIVERSITETSSYKEHUSET NORD-NORGE HF NASJONALT SENTER FOR E-HELSEFORSKNING",
			"HARALDSPLASS DIAKONALE SYKEHUS AS AVD NOKLUS",
		]) {
			expect(exclusionOf(candidate(name, "NO_HOSPITAL", "SÆR")), name).toBe("not-a-place-of-care");
		}
		// A street is no research unit.
		expect(
			exclusionOf(
				candidate("OSLO UNIVERSITETSSYKEHUS HF FORSKNINGSVEIEN - SOMATIKK", "NO_HOSPITAL", "SÆR"),
			),
		).toBeNull();
	});

	it("leaves out a legevakt's car and the nursing homes' on-call service, never a legevakt (#281)", () => {
		// Real names of the register, listed as legevakter until #281.
		for (const name of ["SYKEHJEMSLEGEVAKT STAVANGER", "SKIEN KOMMUNE LEGEVAKTBIL"]) {
			expect(exclusionOf(candidate(name, "NO_EMERGENCY", "ORGL")), name).toBe(
				"not-a-place-of-care",
			);
		}
		expect(exclusionOf(candidate("EKSEMPEL KOMMUNE LEGEVAKT BIL", "NO_EMERGENCY", "ORGL"))).toBe(
			"not-a-place-of-care",
		);
		// Real legevakter stay, and `bil` inside a word is no car.
		for (const name of [
			"STAVANGER LEGEVAKT AVD ARMAUER HANSENS VEI",
			"SKIEN INTERKOMMUNALE LEGEVAKT",
			"LEGEVAKTSENTRALEN",
			"OSLO UNIVERSITETSSYKEHUS HF OSLO LEGEVAKT",
			"LEGEVAKT MED HJEMMEBESØK, ONLINE OG DROPIN OSLO AS",
		]) {
			expect(exclusionOf(candidate(name, "NO_EMERGENCY", "ORGL")), name).toBeNull();
		}
		expect(
			exclusionOf(candidate("EKSEMPEL HF BILDEDIAGNOSTIKK SYKEHUS", "NO_HOSPITAL", "SÆR")),
		).toBeNull();
		expect(exclusionOf(candidate("EKSEMPEL MOBIL TANNKLINIKK", "NO_DENTAL", "FYLK"))).toBeNull();
	});

	it("leaves out the register's auxiliary units unless they name a place of care (#281)", () => {
		const auxiliary = (name: string, kind: string, ownerForm: string) => ({
			...candidate(name, kind, ownerForm),
			auxiliary: true,
		});
		// Real auxiliary units (hjelpeenhetskode 70.100, 82.100, 56.220, 62.100) kept until #281.
		for (const [name, kind, form] of [
			["HELSE MIDT-NORGE RHF HELSEPLATTFORMEN", "NO_HOSPITAL", "SÆR"],
			// The health trust's hospital name is no place of care of the unit's own.
			["NORDLANDSSYKEHUSET HF FORETAKSSTAB/STØTTESTJENESTER -NLSH", "NO_HOSPITAL", "SÆR"],
			["ST OLAVS HOSPITAL HF ENHETER I PROFESSOR BROCHS GATE", "NO_HOSPITAL", "SÆR"],
			["LOVISENBERG DRIFTSTJENESTER AS", "NO_HOSPITAL", "AS"],
			["APOTEK 1 GRUPPEN SERVICEKONTOR", "NO_PHARMACY", "AS"],
			["Q-APOTEKENE AS", "NO_PHARMACY", "AS"],
			["ODONTIA GRUPPEN AS", "NO_DENTAL", "AS"],
			["GJØVIK KOMMUNE FORPLEININGSTJENESTEN", "NO_NURSING_HOME", "ORGL"],
			["NESODDEN KOMMUNE TILDELINGSTEAM", "NO_NURSING_HOME", "ORGL"],
			["KRISTIANSAND KOMMUNE KOMMUNALE AKUTTMEDISINSKE TJENESTER", "NO_GP", "ORGL"],
		] as const) {
			expect(exclusionOf(auxiliary(name, kind, form)), name).toBe("auxiliary-unit");
		}
		// A practice that registered its own office as auxiliary stays.
		expect(exclusionOf(auxiliary("VATNE LEGEKONTOR", "NO_GP", "ORGL"))).toBeNull();
		// The same name without the auxiliary code is kept.
		expect(
			exclusionOf(candidate("GJØVIK KOMMUNE FORPLEININGSTJENESTEN", "NO_NURSING_HOME", "ORGL")),
		).toBeNull();
	});

	it("keeps dental clinics by what dental clinics are called, never a dentist's own name", () => {
		for (const name of [
			"ORIS DENTAL AS AVD 171",
			"TANNHUSET EKSEMPEL AS",
			"CENTRUM TANNKLINIK II AS",
			"EKSEMPEL KJEVEORTOPEDI AS",
			"EKSEMPEL ORALKIRURGI AS",
			"EKSEMPEL TANNMEDISIN AS",
			"MELODENT EKSEMPEL AS",
			"HVITE SMIL AS",
			"OASEN TANNLEGE-SENTER AS",
		]) {
			expect(exclusionOf(candidate(name, "NO_DENTAL")), name).toBeNull();
		}
		// A dental word reads for a dental code only.
		expect(exclusionOf(candidate("EKSEMPEL DENTAL AS", "NO_GP"))).toBe("no-place-of-care-in-name");
		for (const name of [
			"TANNLEGE KARI EKSEMPEL",
			"TANNELGE KARI EKSEMPEL AS",
			"ORALKIRURG KARI EKSEMPEL AS",
			"ENDODONTIST KARI EKSEMPEL AS",
			"TANNPLEIERNE EKSEMPEL OG PRØVE",
		]) {
			expect(exclusionOf(candidate(name, "NO_DENTAL")), name).toBe("named-after-a-person");
		}
		// Dental laboratories make for dentists and see no patient.
		for (const name of [
			"EKSEMPEL TANNTEKNIKK AS",
			"EKSEMPEL DENTALLABORATORIUM AS",
			"MIN PROTESE AS",
		]) {
			expect(exclusionOf(candidate(name, "NO_DENTAL")), name).toBe("not-a-place-of-care");
		}
		expect(exclusionOf(candidate("STUDENTENES EKSEMPEL AS", "NO_DENTAL"))).toBe(
			"no-place-of-care-in-name",
		);
	});

	it("tells a person's practice from a place of care", () => {
		expect(namedAfterPerson("Eksempel legesenter")).toBe(false);
		expect(namedAfterPerson("Eksempel øyelegekontor")).toBe(false);
		expect(namedAfterPerson("Tannlegene i Eksempelgata")).toBe(false);
		expect(namedAfterPerson("Odontia Tannlegene Eksempel")).toBe(false);
		expect(namedAfterPerson("Tannlegene Eksempelsen")).toBe(true);
		expect(namedAfterPerson("Dr Eksempel")).toBe(true);
	});

	it("prints names and post towns re-cased, the company form dropped", () => {
		expect(displayName("EKSEMPEL LEGESENTER AS")).toBe("Eksempel Legesenter");
		expect(displayName("HELSE EKSEMPEL HF AVD VOSS")).toBe("Helse Eksempel HF avd. Voss");
		expect(displayName("SYKEHUSET I EKSEMPEL HF, DPS NORD")).toBe(
			"Sykehuset i Eksempel HF, DPS Nord",
		);
		// A company form inside the name goes too (#357); the key two units are compared by keeps it.
		expect(displayName("EKSEMPEL MEDISINSKE SENTER AS AVD. SØR")).toBe(
			"Eksempel Medisinske Senter avd. Sør",
		);
		expect(displayName("VOLVAT MEDISINSKE SENTER AS STORO")).toBe("Volvat Medisinske Senter Storo");
		expect(displayName("VOLVAT MEDISINSKE SENTER AS OSLO - SENTRUM")).toBe(
			"Volvat Medisinske Senter Oslo - Sentrum",
		);
		expect(displayName("ORIS DENTAL AS AVD 119 HVALER")).toBe("Oris Dental avd. 119 Hvaler");
		expect(displayName("VOLVAT MEDISINSKE SENTER AS STORO", false)).toBe(
			"Volvat Medisinske Senter AS Storo",
		);
		expect(displayName("EKSEMPEL HOLDING ASA")).toBe("Eksempel Holding");
		expect(displayName("EKSEMPEL ØRE-NESE-HALS DA")).toBe("Eksempel Øre-nese-hals");
		expect(displayName("Eksempel klinikk")).toBe("Eksempel klinikk");
		expect(displayTown("MO I RANA")).toBe("Mo i Rana");
		expect(displayTown("")).toBeNull();
	});

	it("keeps the street line of an address, never a care-of line", () => {
		expect(streetOf(["c/o Kari Eksempel", "Eksempelveien 11"])).toEqual({
			street: "Eksempelveien 11",
			careOf: 1,
		});
		expect(streetOf(["2. etasje", "Eksempelgata 1"]).street).toBe("Eksempelgata 1");
		expect(streetOf(["Inngang C, 3 etasje", "Eksempelvegen 5G"]).street).toBe("Eksempelvegen 5G");
		expect(streetOf(["Eksempel helsehus"]).street).toBe("Eksempel helsehus");
		expect(streetOf(["C/O EKSEMPEL AS"])).toEqual({ street: null, careOf: 1 });
		expect(streetKey("Eksempelveien 5 - 7")).toBe("eksempelveien 5");
		expect(streetKey("Eksempelvegen 266-268")).toBe("eksempelvegen 266");
		expect(streetKey("Eksempel gt. 12 D")).toBe("eksempel gt 12d");
		expect(addressKey("3209", "Ragnar Strøms veg 10")).toBe("3209|ragnar strøms veg 10");
	});
});

describe("the Norwegian files", () => {
	it("read the register's establishments and their owners from the fixtures", async () => {
		const dir = fixtures();
		const result = await parseBrreg(join(dir, "underenheter.csv.gz"), join(dir, "enheter.csv.gz"));
		expect(result.lines).toBe(165);
		expect(result.entityLines).toBe(157);
		expect(result.candidates).toBe(164);
		expect(result.rows).toHaveLength(154);
		expect(result.quarantined).toEqual([]);
		expect(result.counters).toEqual({ sharedPhones: 4, invalidPhones: 0, careOfLines: 1 });
		const hospital = result.rows.find((row) => row.nationalId === NO_KEYS.hospital);
		expect(hospital).toMatchObject({
			professionCode: "NO_HOSPITAL",
			name: "Eksempel Universitetssykehus HF avd. Ullevål",
			address: {
				street: "Eksempelveien 1",
				postcode: "0450",
				postTown: "Oslo",
				municipality: "0301",
			},
			phone: null,
		});
		expect(hospital?.qualifications.map((row) => row.source)).toEqual(["naeringskode", "eier"]);
		expect(result.rows.find((row) => row.nationalId === NO_KEYS.pharmacy)?.phone).toBe(
			"+4722123456",
		);
		// The mobile number and the e-mail of the GP practice are never read.
		expect(JSON.stringify(result.rows)).not.toMatch(/912 34 567|\+4791234567|example/);
		for (const key of [
			NO_KEYS.soleProprietorship,
			NO_KEYS.namedAfterDoctor,
			NO_KEYS.physiotherapy,
			NO_KEYS.kitchen,
			NO_KEYS.auxiliary,
		]) {
			expect(result.rows.some((row) => row.nationalId === key)).toBe(false);
		}
		expect(result.skipped["auxiliary-unit"]).toBe(1);
		// A health trust's legevakt, under the hospital code, is a legevakt (#281).
		expect(
			result.rows.find((row) => row.nationalId === NO_KEYS.trustLegevakt)?.professionCode,
		).toBe("NO_EMERGENCY");
		// A dental chain's branch and "Tannhuset": dental clinics without "tannlege" in their name.
		for (const key of [NO_KEYS.dentalChain, NO_KEYS.tannhuset]) {
			expect(result.rows.find((row) => row.nationalId === key)?.professionCode).toBe("NO_DENTAL");
		}
	});

	it("read the address points and postcode centres the run looks up", async () => {
		const dir = fixtures();
		const archive = readFileSync(join(dir, "adresser.zip"));
		const index = await readAddressIndex(
			archive,
			new Set([addressKey("0301", "Eksempelveien 1"), addressKey("5501", "Eksempelgata 99")]),
			new Set(["9008"]),
		);
		expect(index.byAddress.get(addressKey("0301", "Eksempelveien 1"))?.latitude).toBeCloseTo(
			59.97,
			1,
		);
		expect(index.byAddress.has(addressKey("5501", "Eksempelgata 99"))).toBe(false);
		expect(index.byPostcode.get("9008")?.latitude).toBeCloseTo(69.73, 1);
		expect(index.extractedOn).toBe("2026-11-21");
		await expect(readAddressIndex(archive, new Set(), new Set(), 10_000_000)).rejects.toThrow(
			/at least/,
		);
	});

	it("read Kartverket's counties and municipalities, Oslo both", () => {
		const dir = fixtures();
		const sources = parseNoPlaces(readFileSync(join(dir, "fylkerkommuner.json"), "utf8"));
		expect(sources.counties.map((county) => county.code)).toEqual(["03", "32", "46", "50", "55"]);
		const rows = buildNoPlaceRows(sources, []);
		expect(rows.filter((row) => row.kind === "department").map((row) => row.slug)).toEqual([
			"oslo",
			"akershus",
			"vestland",
			"trondelag",
			"troms",
		]);
		expect(rows.find((row) => row.code === "3201")).toMatchObject({
			kind: "commune",
			slug: "baerum",
			department_code: "32",
			parent_kind: "department",
			parent_code: "32",
		});
		expect(rows.find((row) => row.code === "0301")?.slug).toBe("oslo");
		// A renamed place keeps its old slug as an alias.
		const renamed = buildNoPlaceRows(sources, [
			{
				kind: "commune",
				code: "5501",
				name: "Tromsø kommune",
				slug: "tromso-kommune",
				departmentCode: "55",
			},
		]);
		expect(renamed.find((row) => row.code === "5501")).toMatchObject({
			slug: "tromso",
			previous_slug: "tromso-kommune",
		});
		expect(() => parseNoPlaces('[{"fylkesnummer":"12","fylkesnavn":"Hordaland"}]')).toThrow(
			/not one of NO_COUNTIES/,
		);
		expect(() => parseNoPlaces("{}")).toThrow(/not an array/);
	});
});

describe("the Norwegian guards and options", () => {
	const stats = {
		lines: 873_697,
		candidates: 25_832,
		rows: 5_823,
		people: 5_823,
		quarantined: 0,
		bytes: 1,
	};

	it("checks the source against floors and the last run", () => {
		expect(checkNoSource("brreg", stats, null).every((check) => check.ok)).toBe(true);
		const shrunk = checkNoSource("brreg", { ...stats, rows: 4_000, people: 4_000 }, stats);
		expect(shrunk.find((check) => check.name === "brreg.establishments")).toMatchObject({
			ok: false,
			approvable: true,
		});
		const broken = checkNoSource("brreg", { ...stats, quarantined: 1_000 }, null);
		expect(broken.find((check) => check.name === "brreg.quarantine")).toMatchObject({
			ok: false,
			approvable: false,
		});
	});

	it("checks the placing", () => {
		expect(
			checkNoPlaces({ address: 90, postcode: 9, municipality: 1, unplaced: 0 }).every((c) => c.ok),
		).toBe(true);
		const off = checkNoPlaces({ address: 10, postcode: 80, municipality: 0, unplaced: 10 });
		expect(off.map((check) => check.ok)).toEqual([false, false]);
	});

	it("reads its flags and environment", () => {
		expect(parseNoSources(undefined)).toEqual(["brreg"]);
		expect(() => parseNoSources("dmp")).toThrow(/Unknown Norwegian source/);
		const options = buildNoOptions(
			new Map<string, string | true>([
				["dry-run", true],
				["offline", true],
			]),
			{ DATABASE_URL: "postgres://x/y", ETL_NO_ADRESSER_URL: "https://example.test/a.zip" },
		);
		expect(options).toMatchObject({
			dryRun: true,
			offline: true,
			sources: ["brreg"],
			appUrl: null,
		});
		expect(options.urls.adresser).toBe("https://example.test/a.zip");
		expect(options.urls.underenheter).toMatch(
			/^https:\/\/data\.brreg\.no\/.*underenheter\/lastned\/csv$/,
		);
	});
});
