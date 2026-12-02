/**
 * Generates the SYNTHETIC fixtures in `fixtures/be/` and `fixtures/geonames/BE*.txt`: Flanders'
 * recognised care facilities as Digitaal Vlaanderen's OGC API answers them (a GeoJSON feature
 * collection), Wallonia's establishments for older people as the Public Service of Wallonia's CSV
 * download gives them (`;`-separated, a BOM, column names in capitals), INAMI's list of the
 * maisons médicales paid by the forfait as its workbook writes it (a bilingual header, notes under
 * the list), and GeoNames' Belgian extract, postal codes and alternate names, filled with
 * fictitious places of care.
 *
 * Every place of care is made up: names say "Voorbeeld", "Proef" or "Exemple", CoBRHA numbers are
 * 99xxx, Public Service of Wallonia numbers end in 9xx, INAMI numbers are 899xxxxx, streets are
 * invented. The Walloon list's
 * director, representative, organising body, e-mail and fax columns are filled with placeholders
 * the import must never read (`NEVER_READ`). Never commit real rows. Run with
 * `bun run --cwd packages/etl fixtures:be`.
 *
 * The provinces, municipalities (with Statbel's NIS codes), localities and postcodes are GeoNames'
 * public names, codes and points.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeXlsxSheets } from "../src/lib/xlsx";

export const BE_FIXTURES = join(import.meta.dirname, "be");
const GEONAMES_FIXTURES = join(import.meta.dirname, "geonames");

/** The day the fixtures' places are said to be read. */
export const BE_FIXTURE_PLACES_DATE = "2026-11-30";

/** What the Walloon fixture writes in the columns the import never reads. */
export const NEVER_READ = [
	"Testdirecteur Exemple",
	"Testmandataire Exemple",
	"testpersonne@example.invalid",
	"Pouvoir Organisateur Exemple",
	"0999999999",
];

/** GeoNames' first-level divisions: code, name. */
const REGIONS: [string, string][] = [
	["BRU", "Bruxelles-Capitale"],
	["VLG", "Flanders"],
	["WAL", "Wallonia"],
];

/** GeoNames' second-level divisions: region, code, name. */
const PROVINCES: [string, string, string][] = [
	["VLG", "VAN", "Provincie Antwerpen"],
	["VLG", "VBR", "Provincie Vlaams-Brabant"],
	["WAL", "WBR", "Province du Brabant Wallon"],
	["VLG", "VWV", "Provincie West-Vlaanderen"],
	["VLG", "VOV", "Provincie Oost-Vlaanderen"],
	["WAL", "WHT", "Province du Hainaut"],
	["WAL", "WLG", "Province de Liège"],
	["VLG", "VLI", "Provincie Limburg"],
	["WAL", "WLX", "Province du Luxembourg"],
	["WAL", "WNA", "Province de Namur"],
	["BRU", "BRU", "Bruxelles-Capitale"],
];

type Municipality = {
	nis: string;
	name: string;
	region: string;
	province: string;
	arrondissement: string;
	latitude: number;
	longitude: number;
	population: number;
	postcodes: string[];
};

/** GeoNames' municipalities used (fourth-level divisions, by NIS code), one at least per province. */
export const BE_FIXTURE_MUNICIPALITIES: Municipality[] = [
	{
		nis: "11002",
		name: "Antwerpen",
		region: "VLG",
		province: "VAN",
		arrondissement: "11",
		latitude: 51.2663,
		longitude: 4.37077,
		population: 525935,
		postcodes: ["2000", "2018"],
	},
	{
		nis: "11055",
		name: "Zoersel",
		region: "VLG",
		province: "VAN",
		arrondissement: "11",
		latitude: 51.2675,
		longitude: 4.71262,
		population: 21944,
		postcodes: ["2980"],
	},
	{
		nis: "11023",
		name: "Kapellen",
		region: "VLG",
		province: "VAN",
		arrondissement: "11",
		latitude: 51.31463,
		longitude: 4.4383,
		population: 26850,
		postcodes: ["2950"],
	},
	{
		nis: "24062",
		name: "Leuven",
		region: "VLG",
		province: "VBR",
		arrondissement: "24",
		latitude: 50.87967,
		longitude: 4.70078,
		population: 101624,
		postcodes: ["3000"],
	},
	{
		nis: "25112",
		name: "Wavre",
		region: "WAL",
		province: "WBR",
		arrondissement: "25",
		latitude: 50.71925,
		longitude: 4.59262,
		population: 34396,
		postcodes: ["1300"],
	},
	{
		nis: "31005",
		name: "Brugge",
		region: "VLG",
		province: "VWV",
		arrondissement: "31",
		latitude: 51.25,
		longitude: 3.21667,
		population: 118325,
		postcodes: ["8000"],
	},
	{
		nis: "34022",
		name: "Kortrijk",
		region: "VLG",
		province: "VWV",
		arrondissement: "34",
		latitude: 50.82803,
		longitude: 3.26487,
		population: 77109,
		postcodes: ["8500", "8501"],
	},
	{
		nis: "34040",
		name: "Waregem",
		region: "VLG",
		province: "VWV",
		arrondissement: "34",
		latitude: 50.88106,
		longitude: 3.40259,
		population: 38266,
		postcodes: ["8790"],
	},
	{
		nis: "44021",
		name: "Gent",
		region: "VLG",
		province: "VOV",
		arrondissement: "44",
		latitude: 51.07304,
		longitude: 3.73664,
		population: 262219,
		postcodes: ["9000"],
	},
	{
		nis: "52011",
		name: "Charleroi",
		region: "WAL",
		province: "WHT",
		arrondissement: "52",
		latitude: 50.413,
		longitude: 4.44654,
		population: 202267,
		postcodes: ["6000"],
	},
	{
		nis: "62063",
		name: "Liège",
		region: "WAL",
		province: "WLG",
		arrondissement: "62",
		latitude: 50.62564,
		longitude: 5.59837,
		population: 197327,
		postcodes: ["4000"],
	},
	{
		nis: "71016",
		name: "Genk",
		region: "VLG",
		province: "VLI",
		arrondissement: "71",
		latitude: 50.96619,
		longitude: 5.49511,
		population: 66227,
		postcodes: ["3600"],
	},
	{
		nis: "71072",
		name: "Hasselt",
		region: "VLG",
		province: "VLI",
		arrondissement: "71",
		latitude: 50.91498,
		longitude: 5.33249,
		population: 80000,
		postcodes: ["3500"],
	},
	{
		nis: "81001",
		name: "Arlon",
		region: "WAL",
		province: "WLX",
		arrondissement: "81",
		latitude: 49.67728,
		longitude: 5.79505,
		population: 29858,
		postcodes: ["6700"],
	},
	{
		nis: "82039",
		name: "Bastogne",
		region: "WAL",
		province: "WLX",
		arrondissement: "82",
		latitude: 50.03219,
		longitude: 5.7216,
		population: 15894,
		postcodes: ["6600", "6687"],
	},
	{
		nis: "92094",
		name: "Namur",
		region: "WAL",
		province: "WNA",
		arrondissement: "92",
		latitude: 50.46821,
		longitude: 4.86729,
		population: 110779,
		postcodes: ["5000"],
	},
	{
		nis: "93088",
		name: "Walcourt",
		region: "WAL",
		province: "WNA",
		arrondissement: "93",
		latitude: 50.2539,
		longitude: 4.43521,
		population: 18430,
		postcodes: ["5650"],
	},
	{
		nis: "21004",
		name: "City of Brussels",
		region: "BRU",
		province: "BRU",
		arrondissement: "21",
		latitude: 50.85115,
		longitude: 4.34526,
		population: 181726,
		postcodes: ["1000", "1020"],
	},
	{
		nis: "21009",
		name: "Ixelles",
		region: "BRU",
		province: "BRU",
		arrondissement: "21",
		latitude: 50.82157,
		longitude: 4.37389,
		population: 86876,
		postcodes: ["1050"],
	},
	{
		nis: "63023",
		name: "Eupen",
		region: "WAL",
		province: "WLG",
		arrondissement: "63",
		latitude: 50.6283,
		longitude: 6.0368,
		population: 19762,
		postcodes: ["4700"],
	},
];

/**
 * Localities beyond the municipalities' seats: name, NIS code, latitude, longitude, postcode.
 * Borgerhout is a district of Antwerpen, Heule a section of Kortrijk, Laeken of the City of
 * Brussels, Bertogne a former municipality merged into Bastogne in 2025.
 */
const LOCALITIES: [string, string, number, number, string][] = [
	["Borgerhout", "11002", 51.20957, 4.43539, "2140"],
	["Heule", "34022", 50.83752, 3.23818, "8501"],
	["Laeken", "21004", 50.87585, 4.34844, "1020"],
	["Bertogne", "82039", 50.08364, 5.66689, "6687"],
];

/** A line of GeoNames' extract (19 tab-separated fields). */
function geonamesLine(fields: {
	id: string;
	name: string;
	featureClass: "A" | "P";
	code: string;
	admin1: string;
	admin2?: string;
	admin3?: string;
	admin4?: string;
	latitude: number;
	longitude: number;
	population: number;
}): string {
	return [
		fields.id,
		fields.name,
		fields.name,
		"",
		fields.latitude,
		fields.longitude,
		fields.featureClass,
		fields.code,
		"BE",
		"",
		fields.admin1,
		fields.admin2 ?? "",
		fields.admin3 ?? "",
		fields.admin4 ?? "",
		fields.population,
		"",
		"50",
		"Europe/Brussels",
		"2026-11-01",
	].join("\t");
}

/** GeoNames' extract: the regions, provinces, municipalities, their seats and other localities. */
export function geonamesExtract(): string {
	const lines: string[] = [];
	for (const [index, [code, name]] of REGIONS.entries()) {
		lines.push(
			geonamesLine({
				id: `81${index}`,
				name,
				featureClass: "A",
				code: "ADM1",
				admin1: code,
				latitude: 50.5,
				longitude: 4.5,
				population: 0,
			}),
		);
	}
	for (const [index, [region, code, name]] of PROVINCES.entries()) {
		lines.push(
			geonamesLine({
				id: `82${index}`,
				name,
				featureClass: "A",
				code: "ADM2",
				admin1: region,
				admin2: code,
				latitude: 50.5,
				longitude: 4.5,
				population: 0,
			}),
		);
	}
	for (const unit of BE_FIXTURE_MUNICIPALITIES) {
		const admin = {
			admin1: unit.region,
			admin2: unit.province,
			admin3: unit.arrondissement,
			admin4: unit.nis,
		};
		lines.push(
			geonamesLine({
				id: `83${unit.nis}`,
				name: unit.name,
				featureClass: "A",
				code: "ADM4",
				...admin,
				latitude: unit.latitude,
				longitude: unit.longitude,
				population: unit.population,
			}),
		);
		lines.push(
			geonamesLine({
				id: `84${unit.nis}`,
				name: unit.name === "City of Brussels" ? "Brussel" : unit.name,
				featureClass: "P",
				code: "PPLA4",
				...admin,
				latitude: unit.latitude,
				longitude: unit.longitude,
				population: unit.population,
			}),
		);
	}
	for (const [index, [name, nis, latitude, longitude]] of LOCALITIES.entries()) {
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		if (!unit) throw new Error(`no municipality ${nis}`);
		lines.push(
			geonamesLine({
				id: `85${index}`,
				name,
				featureClass: "P",
				code: "PPL",
				admin1: unit.region,
				admin2: unit.province,
				admin3: unit.arrondissement,
				admin4: nis,
				latitude,
				longitude,
				population: 10_000,
			}),
		);
	}
	return `${lines.join("\n")}\n`;
}

/** GeoNames' postal codes: each municipality's postcodes at its seat, each locality's at its own. */
export function postcodesFile(): string {
	const lines: string[] = [];
	const line = (
		code: string,
		name: string,
		unit: Municipality,
		latitude: number,
		longitude: number,
	) =>
		[
			"BE",
			code,
			name,
			unit.region,
			unit.region,
			unit.province,
			unit.province,
			"",
			unit.arrondissement,
			latitude,
			longitude,
			"4",
		].join("\t");
	for (const unit of BE_FIXTURE_MUNICIPALITIES) {
		const name = unit.name === "City of Brussels" ? "Bruxelles" : unit.name;
		for (const code of unit.postcodes) {
			if (LOCALITIES.some(([, nis, , , postcode]) => nis === unit.nis && postcode === code))
				continue;
			lines.push(line(code, name, unit, unit.latitude, unit.longitude));
		}
	}
	for (const [name, nis, latitude, longitude, code] of LOCALITIES) {
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		if (unit) lines.push(line(code, name, unit, latitude, longitude));
	}
	return `${lines.join("\n")}\n`;
}

/** The populated places `etl:place-names --country be` reads, and their alternate names. */
export function placeNamesFiles(): { extract: string; alternateNames: string } {
	const seats = [
		{
			id: "9200001",
			name: "Antwerpen",
			nis: "11002",
			population: 525935,
			names: [
				["fr", "Anvers"],
				["en", "Antwerp"],
			],
		},
		{
			id: "9200002",
			name: "Liège",
			nis: "62063",
			population: 195278,
			names: [
				["nl", "Luik"],
				["de", "Lüttich"],
			],
		},
		{
			id: "9200003",
			name: "Gent",
			nis: "44021",
			population: 265086,
			names: [
				["fr", "Gand"],
				["en", "Ghent"],
			],
		},
	] as const;
	const extract = seats.map((seat) => {
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === seat.nis);
		if (!unit) throw new Error(`no municipality ${seat.nis}`);
		return geonamesLine({
			id: seat.id,
			name: seat.name,
			featureClass: "P",
			code: "PPLA2",
			admin1: unit.region,
			admin2: unit.province,
			admin3: unit.arrondissement,
			admin4: unit.nis,
			latitude: unit.latitude,
			longitude: unit.longitude,
			population: seat.population,
		});
	});
	const alternateNames = seats.flatMap((seat, index) =>
		seat.names.map(([lang, name], position) =>
			[`930000${index}${position}`, seat.id, lang, name].join("\t"),
		),
	);
	return { extract: `${extract.join("\n")}\n`, alternateNames: `${alternateNames.join("\n")}\n` };
}

/** A point a little off a municipality's seat, so pins do not all sit on one spot. */
function near(nis: string, step: number): [number, number] {
	const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
	if (!unit) throw new Error(`no municipality ${nis}`);
	const angle = step * 2.399;
	const radius = 0.004 + (step % 5) * 0.002;
	return [
		Math.round((unit.longitude + Math.cos(angle) * radius) * 1e8) / 1e8,
		Math.round((unit.latitude + Math.sin(angle) * radius * 0.6) * 1e8) / 1e8,
	];
}

type FlemishSite = {
	hcoid: number;
	kind: string;
	label: string;
	name: string;
	facility: string;
	street: string;
	number: string;
	box?: string;
	postcode: string;
	/** The municipality as the list writes it, often in French or a former municipality's name. */
	town: string;
	nis: string;
};

const FLEMISH_KIND_LABELS: Readonly<Record<string, string>> = {
	AlgemeenZiekenhuis: "Algemeen ziekenhuis",
	PsychiatrischZiekenhuis: "Psychiatrisch ziekenhuis",
	Woonzorgcentrum: "Woonzorgcentrum met/zonder RVT-bedden",
	PsychiatrischVerzorgingstehuis: "Psychiatrisch verzorgingstehuis",
	CentrumGeestelijkeGezondheidszorg: "Centrum voor geestelijke gezondheidszorg",
	DienstThuisverpleging: "Dienst voor Thuisverpleging",
	LokaalDienstencentrum: "Lokaal dienstencentrum",
	Spoed: "Spoed",
	CentrumKortverblijf: "Centrum voor Kortverblijf",
	GroepAssistentiewoningen: "Groep van Assistentiewoningen",
};

/** The Flemish sites the end-to-end tests read by name and key. */
export const FLEMISH_SITES: FlemishSite[] = [
	// A hospital with two campuses: each keyed apart, named after its facility.
	{
		hcoid: 99901,
		kind: "AlgemeenZiekenhuis",
		label: "",
		name: "Campus Proefveld",
		facility: "AZ Voorbeeld",
		street: "Proefveldlaan",
		number: "1",
		postcode: "9000",
		town: "Gand",
		nis: "44021",
	},
	{
		hcoid: 99901,
		kind: "AlgemeenZiekenhuis",
		label: "",
		name: "Campus Voorbeeldhof",
		facility: "AZ Voorbeeld",
		street: "Voorbeeldhof",
		number: "10",
		postcode: "8000",
		town: "Bruges",
		nis: "31005",
	},
	// The same campus's emergency department: a service of the campus, never a page of its own.
	{
		hcoid: 99901,
		kind: "Spoed",
		label: "",
		name: "Campus Proefveld",
		facility: "AZ Voorbeeld",
		street: "Proefveldlaan",
		number: "1",
		postcode: "9000",
		town: "Gand",
		nis: "44021",
	},
	{
		hcoid: 99902,
		kind: "AlgemeenZiekenhuis",
		label: "",
		name: "Voorbeeldziekenhuis Leuven",
		facility: "Voorbeeldziekenhuis Leuven",
		street: "Proefstraat",
		number: "49",
		postcode: "3000",
		town: "Louvain",
		nis: "24062",
	},
	{
		hcoid: 99903,
		kind: "PsychiatrischZiekenhuis",
		label: "",
		name: "Psychiatrisch Ziekenhuis Proefhoeve",
		facility: "Psychiatrisch Ziekenhuis Proefhoeve",
		street: "Proefhoevedreef",
		number: "39",
		postcode: "2980",
		town: "Zoersel",
		nis: "11055",
	},
	{
		hcoid: 99904,
		kind: "PsychiatrischVerzorgingstehuis",
		label: "",
		name: "PVT Voorbeeldtuin",
		facility: "PVT Voorbeeldtuin",
		street: "Tuinlaan",
		number: "7",
		postcode: "2950",
		town: "Kapellen",
		nis: "11023",
	},
	// A mental-health centre whose own name only says its kind, with a second site.
	{
		hcoid: 99905,
		kind: "CentrumGeestelijkeGezondheidszorg",
		label: "",
		name: "Centrum voor Geestelijke Gezondheidszorg",
		facility: "CGG Voorbeeldregio",
		street: "Voorbeeldplein",
		number: "4",
		postcode: "3600",
		town: "Genk",
		nis: "71016",
	},
	{
		hcoid: 99905,
		kind: "CentrumGeestelijkeGezondheidszorg",
		label: "",
		name: "CGG Voorbeeldregio - locatie Hasselt",
		facility: "CGG Voorbeeldregio",
		street: "Proefweg",
		number: "22",
		box: "3",
		postcode: "3500",
		town: "Hasselt",
		nis: "71072",
	},
	{
		hcoid: 99906,
		kind: "DienstThuisverpleging",
		label: "",
		name: "Thuisverpleging Voorbeeldzorg",
		facility: "Voorbeeldzorg",
		street: "Zorgstraat",
		number: "54",
		postcode: "8790",
		town: "Waregem",
		nis: "34040",
	},
	// A name in capitals, in a section (Heule) of Kortrijk.
	{
		hcoid: 99907,
		kind: "DienstThuisverpleging",
		label: "",
		name: "TV THUISVERPLEGING PROEF HEULE",
		facility: "Proef",
		street: "Heulsestraat",
		number: "8",
		postcode: "8501",
		town: "Heule",
		nis: "34022",
	},
	// A care home in Brussels (Laeken), recognised by Flanders.
	{
		hcoid: 99908,
		kind: "Woonzorgcentrum",
		label: "",
		name: "WZC Voorbeeldhuis Laken",
		facility: "Voorbeeldhuis Laken",
		street: "Proeflaan",
		number: "12",
		postcode: "1020",
		town: "Laken",
		nis: "21004",
	},
	// A care home in Borgerhout, a district of Antwerpen.
	{
		hcoid: 99909,
		kind: "Woonzorgcentrum",
		label: "",
		name: "WZC Proefhof Borgerhout",
		facility: "Proefhof",
		street: "Proefhofstraat",
		number: "3",
		postcode: "2140",
		town: "Borgerhout",
		nis: "11002",
	},
	{
		hcoid: 99910,
		kind: "Woonzorgcentrum",
		label: "",
		name: "WZC Voorbeeldhof",
		facility: "Voorbeeldhof",
		street: "Voorbeeldstraat",
		number: "12",
		postcode: "9000",
		town: "Gent",
		nis: "44021",
	},
];

/** The Flemish municipalities the generated care homes are spread over. */
const FLEMISH_SPREAD = [
	"11002",
	"24062",
	"31005",
	"34022",
	"34040",
	"44021",
	"71016",
	"71072",
	"21004",
];

/** Flanders' list: the sites above, a hundred generated care homes and other kinds left out. */
export function flemishCollection(): object {
	const sites: FlemishSite[] = [...FLEMISH_SITES];
	for (let index = 0; index < 100; index++) {
		const nis = FLEMISH_SPREAD[index % FLEMISH_SPREAD.length] ?? "44021";
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		sites.push({
			hcoid: 99_100 + index,
			kind: "Woonzorgcentrum",
			label: "",
			name: `WZC Voorbeeld ${index + 1}`,
			facility: `Voorbeeld ${index + 1}`,
			street: `Voorbeeldstraat`,
			number: String(100 + index),
			postcode: unit?.postcodes[0] ?? "9000",
			town: unit?.name ?? "Gent",
			nis,
		});
	}
	// Kinds left out: local service centres, short stays, assisted living.
	const others = ["LokaalDienstencentrum", "CentrumKortverblijf", "GroepAssistentiewoningen"];
	for (let index = 0; index < 105; index++) {
		const nis = FLEMISH_SPREAD[index % FLEMISH_SPREAD.length] ?? "44021";
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		sites.push({
			hcoid: 99_400 + index,
			kind: others[index % others.length] ?? "LokaalDienstencentrum",
			label: "",
			name: `Proefcentrum ${index + 1}`,
			facility: `Proefcentrum ${index + 1}`,
			street: "Proefcentrumstraat",
			number: String(index + 1),
			postcode: unit?.postcodes[0] ?? "9000",
			town: unit?.name ?? "Gent",
			nis,
		});
	}
	// The same care home twice (the list repeats a site): one page.
	const repeated = sites.find((site) => site.hcoid === 99910);
	if (repeated) sites.push({ ...repeated });
	const features = sites.map((site, index) => {
		const [longitude, latitude] = near(site.nis, index);
		return {
			type: "Feature",
			id: `POI.${9_900_000 + index}`,
			geometry: { type: "Point", coordinates: [longitude, latitude] },
			geometry_name: "SHAPE",
			properties: {
				POID: 9_900_000 + index,
				CREATED: "2026-11-01T00:00:00Z",
				UPDATED: "2026-11-01T00:00:00Z",
				BEGINDATUM: null,
				EINDDATUM: null,
				NAAM: site.name,
				ALTNAAM: site.facility,
				NOTITIE: null,
				OMSCHR: " ",
				TELEFOON: null,
				EMAIL: null,
				STRAAT: site.street,
				HUISNUMMER: site.number,
				BUSNUMMER: site.box ?? null,
				POSTCODE: site.postcode,
				GEMEENTE: site.town,
				ADRESTYPE: "Adres zoals bepaald door bron van de data",
				PUNTTYPE: "center",
				PUNTKWAL: "self-defined",
				PUNTAUT: "Departement Zorg",
				PUNTAUTTY: "owner",
				POITYPE_NAAM: site.kind,
				POITYPE: FLEMISH_KIND_LABELS[site.kind] ?? site.kind,
				POITYPESYM: null,
				CATEGORIE_NAAM: "GezondheidszorgEnWoonzorg",
				CATEGORIE: "Gezondheidszorg en Woonzorg",
				THEMA_NAAM: "WelzijnGezondheidEnGezin",
				THEMA: "Welzijn, gezondheid en gezin",
				LINK1: "https://www.departementzorg.be/",
				LINKOMSCH1: "Meer info over Departement Zorg",
				LITYOMSCH1: "bijkomende informatie",
				LINK2: `https://publiek.departementzorg.be/Cobrha/hcoid/WVG_VAZG${site.hcoid}`,
				LINKOMSCH2: "Link naar detailfiche",
				LITYOMSCH2: "bijkomende informatie",
				LICTYPE: "Modellicentie_Gratis_Hergebruik",
				AUTEUR: "Departement Zorg",
				PRODUCT: "GezondheidszorgEnWoonzorg",
			},
		};
	});
	return {
		type: "FeatureCollection",
		features,
		totalFeatures: "unknown",
		numberReturned: features.length,
		timeStamp: "2026-11-30T00:00:00Z",
		crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::4326" } },
	};
}

type WalloonHome = {
	spw: string;
	type: "MR" | "RS" | "CJ";
	name: string;
	address: string;
	postcode: number;
	locality: string;
	/** The NIS code the list gives (Bastogne's former one for a home of 2023's list). */
	nis: string;
	tel: string | null;
	point: boolean;
	at: string;
	/** A site of another home (`ETAT = OUV_SITE`): the home's SPW number (`LIEN_ET`). */
	siteOf?: string;
	/** At the point of this home (its SPW number), not one of its own. */
	pointOf?: string;
};

/** The date the Walloon fixture's records say they were extracted (`DATE_TRANS`). */
export const BE_FIXTURE_WALLOON_DATE = "2026-11-30";

/** The Walloon care homes the end-to-end tests read by name and key. */
export const WALLOON_HOMES: WalloonHome[] = [
	{
		spw: "MR/162063901",
		type: "MR",
		name: "Résidence Exemple des Saules (MR)",
		address: "Rue de l'Exemple, 62",
		postcode: 4000,
		locality: "LIEGE",
		nis: "62063",
		tel: "+32-4-2345678",
		point: true,
		at: "62063",
	},
	{
		spw: "MR/192094902",
		type: "MR",
		name: "Home Exemple Sainte-Anne (MR)",
		address: "Avenue de l'Essai, 3",
		postcode: 5000,
		locality: "NAMUR",
		nis: "92094",
		tel: "+32-475-123456",
		point: true,
		at: "92094",
	},
	// A home of the former municipality of Bastogne (82003, merged in 2025): placed in Bastogne.
	{
		spw: "MR/182003903",
		type: "MR",
		name: "Résidence Exemple du Plateau (MR)",
		address: "Rue du Plateau, 1",
		postcode: 6600,
		locality: "BASTOGNE",
		nis: "82003",
		tel: "+32-61-212345",
		point: true,
		at: "82039",
	},
	// A home without a point: at its municipality's centre.
	{
		spw: "MR/193088904",
		type: "MR",
		name: "Maison de repos Exemple (MR)",
		address: "Chaussée de l'Essai, 15",
		postcode: 5650,
		locality: "WALCOURT",
		nis: "93088",
		tel: null,
		point: false,
		at: "93088",
	},
	{
		spw: "MR/181001905",
		type: "MR",
		name: "Résidence Exemple d'Arlon (MR)",
		address: "Rue des Essais, 9",
		postcode: 6700,
		locality: "ARLON",
		nis: "81001",
		tel: "+32-63-223344",
		point: true,
		at: "81001",
	},
	// A site of the Liège home at the home's own address, its street spelt otherwise: merged into
	// the home's page.
	{
		spw: "MR/162063906",
		type: "MR",
		name: "Les Saules Exemple (MR)",
		address: "Rue de l'Exemples, 62",
		postcode: 4000,
		locality: "LIEGE",
		nis: "62063",
		tel: "-",
		point: true,
		at: "62063",
		siteOf: "MR/162063901",
		pointOf: "MR/162063901",
	},
	// A site of the Namur home at another address: a page of its own.
	{
		spw: "MR/192094907",
		type: "MR",
		name: "Home Exemple Sainte-Anne - Site 2 (MR)",
		address: "Rue du Second Site, 7",
		postcode: 5000,
		locality: "NAMUR",
		nis: "92094",
		tel: "-",
		point: true,
		at: "92094",
		siteOf: "MR/192094902",
	},
];

/** The Walloon municipalities the generated homes are spread over. */
const WALLOON_SPREAD = ["62063", "92094", "52011", "25112", "81001", "93088", "82039"];

/** Wallonia's list: the homes above, generated homes, service flats and day centres left out. */
export function walloonRecords(): object[] {
	const homes: WalloonHome[] = [...WALLOON_HOMES];
	const kinds: ("MR" | "RS" | "CJ")[] = ["MR", "MR", "RS", "CJ"];
	for (let index = 0; index < 110; index++) {
		const nis = WALLOON_SPREAD[index % WALLOON_SPREAD.length] ?? "62063";
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		const type = kinds[index % kinds.length] ?? "MR";
		homes.push({
			spw: `${type}/1${nis}${String(100 + index).padStart(3, "0")}`,
			type,
			name: `Résidence Exemple ${index + 1} (${type})`,
			address: `Rue de l'Exemple, ${index + 1}`,
			postcode: Number(unit?.postcodes[0] ?? "4000"),
			locality: (unit?.name ?? "Liège").toUpperCase(),
			nis,
			tel: `+32-81-${220_000 + index}`,
			point: true,
			at: nis,
		});
	}
	const pointOf = (home: WalloonHome, index: number): [number, number] => {
		const at = home.pointOf ? homes.findIndex((other) => other.spw === home.pointOf) : -1;
		const source = at >= 0 ? homes[at] : undefined;
		return source ? near(source.at, at + 50) : near(home.at, index + 50);
	};
	return homes.map((home, index) => {
		const [longitude, latitude] = pointOf(home, index);
		return {
			objectid: 9_000 + index,
			spw_id: home.spw,
			inami: home.siteOf ? null : 99_000_000 + index,
			type_et: home.type,
			impl: home.siteOf ? "MULTI" : "MONO",
			etat: home.siteOf ? "OUV_SITE" : "OUV",
			lien_et: home.siteOf ?? null,
			nom_et: home.name,
			adresse: home.address,
			cpostal: home.postcode,
			localite: home.locality,
			tel: home.tel,
			fax: "+32-4-9999999",
			mail: NEVER_READ[2],
			nom_dir: NEVER_READ[0],
			bce_nne_id: NEVER_READ[4],
			type_po: "ASBL",
			nom_po: NEVER_READ[3],
			secteur: "ASSOC",
			nom_repr_po: NEVER_READ[1],
			fxt_mr: home.type === "MR" ? 60 : null,
			province: "LIEGE",
			arrond: "LIEGE",
			commune: home.locality,
			gps_lat: home.point ? latitude : null,
			gps_lon: home.point ? longitude : null,
			prov_ins: 6,
			arr_ins: Number(home.nis.slice(0, 2)),
			comm_ins: Number(home.nis),
			et_spw_id_tri: home.siteOf ?? home.spw,
			date_trans: `${BE_FIXTURE_WALLOON_DATE}T16:21:20`,
		};
	});
}

/**
 * Wallonia's list as the Public Service of Wallonia's CSV download writes it: a BOM, `;`, every
 * value quoted, column names in capitals, an empty value for none.
 */
export function walloonCsv(records: object[] = walloonRecords()): string {
	const columns = Object.keys(records[0] ?? {});
	const quote = (value: unknown) =>
		`"${value === null || value === undefined ? "" : String(value).replaceAll('"', '""')}"`;
	const lines = [
		columns.map((column) => column.toUpperCase()).join(";"),
		...records.map((record) =>
			columns.map((column) => quote((record as Record<string, unknown>)[column])).join(";"),
		),
	];
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * INAMI's maisons médicales as its workbook lists them: number, the forfait's care, name, street,
 * postcode, town. Six centres of their own; one whose forfait covers nursing only and one named
 * after a doctor, left out; one that is a Flemish home nursing service the regional list gives
 * (the same name and address, in capitals), which credits INAMI on that page; two that are both
 * the same Flemish care home, ambiguous and left out; one in a postcode no municipality has.
 */
export const INAMI_CENTRES: readonly (readonly [string, string, string, string, string, string])[] =
	[
		[
			"89900101",
			"111",
			"MAISON MEDICALE EXEMPLE DU MIDI",
			"rue de l'Exemple  12 / 3",
			"1000",
			"BRUXELLES",
		],
		["89900202", "101", "Wijkgezondheidscentrum Voorbeeldwijk", "Proefstraat 101", "9000", "GENT"],
		["89900303", "111", "Maison Médicale L'Exemple", "Rue des Essais, 7", "6000", "Charleroi"],
		["89900404", "110", "MEDISCH HUIS PROEFPRAKTIJK", "PROEFLAAN 45 BUS 2", "2000", "ANTWERPEN"],
		["89900505", "111", "Maison de Santé Exemple", "Avenue de l'Essai 3", "4000", "LIEGE"],
		["89900606", "101", "Wijkgezondheidscentrum Proefpunt", "Proefplein 8", "1050", "ELSENE"],
		["89900707", "001", "Huize Proef", "Proefdreef 1", "2000", "ANTWERPEN"],
		["89900808", "111", "Cabinet Médical Dr Exemple", "Rue du Test 5", "5000", "NAMUR"],
		["89900909", "101", "THUISVERPLEGING VOORBEELDZORG", "ZORGSTRAAT 54", "8790", "WAREGEM"],
		["89901010", "111", "WZC Proefhof Borgerhout", "Proefhofstraat 3", "2140", "ANTWERPEN"],
		["89901111", "111", "WZC Proefhof Borgerhout", "Proefhofstraat 3", "2140", "BORGERHOUT"],
		[
			"89901212",
			"111",
			"Maison Médicale Exemple Inconnue",
			"Rue Nulle Part 1",
			"9999",
			"NULLEPART",
		],
	];

/**
 * A hundred and fifty more centres of their own, spread over the municipalities, so the list
 * passes the import's floors (at least 150 centres).
 */
export const INAMI_SPREAD: readonly (readonly [string, string, string, string, string, string])[] =
	Array.from({ length: 150 }, (_, index) => {
		const nis = FLEMISH_SPREAD[index % FLEMISH_SPREAD.length] ?? "44021";
		const unit = BE_FIXTURE_MUNICIPALITIES.find((candidate) => candidate.nis === nis);
		return [
			String(89_950_000 + index),
			index % 2 === 0 ? "111" : "101",
			`Wijkgezondheidscentrum Proef ${index + 1}`,
			`Proefwijkstraat ${index + 1}`,
			unit?.postcodes[0] ?? "9000",
			(unit?.name ?? "Gent").toUpperCase(),
		] as const;
	});

/** Every centre of the fixture workbook. */
export const INAMI_ALL = [...INAMI_CENTRES, ...INAMI_SPREAD];

/** INAMI's workbook: the header, the centres, then its notes in the second column. */
export function inamiWorkbook(centres: typeof INAMI_CENTRES = INAMI_ALL): Buffer {
	return writeXlsxSheets(
		[
			{
				name: "Feuil1",
				rows: [
					[
						"Nr - N°",
						"Nr - N°",
						"Naam - Nom",
						"Adres - Adresse",
						"Postnummer - Code postal",
						"Gemeente - Commune",
					],
					...centres,
					["", "", "", "", "", ""],
					[
						"",
						"La seconde partie du numéro INAMI correspond aux types de soins compris dans le forfait, par exemple : ",
						"",
						"",
					],
					["", "111 = Médecine générale / soins kiné / soins infirmiers", "", ""],
					[
						"",
						"Het tweede deel van het RIZIV-nummer komt overeen met de types zorg die in het forfait vervat zitten, bijvoorbeeld:",
						"",
						"",
					],
				],
			},
		],
		{ deflate: true },
	);
}

export function writeBeFixtures(dir = BE_FIXTURES): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, "vazg-zorgvoorzieningen.json"),
		`${JSON.stringify(flemishCollection(), null, 1)}\n`,
	);
	writeFileSync(join(dir, "spw-etab-aines.csv"), walloonCsv());
	writeFileSync(join(dir, "inami-maisons-medicales.xlsx"), inamiWorkbook());
	writeFileSync(join(dir, "be-geonames.txt"), geonamesExtract());
	writeFileSync(join(dir, "be-postcodes.txt"), postcodesFile());
	writeFileSync(join(dir, "be-places-state.json"), `{ "date": "${BE_FIXTURE_PLACES_DATE}" }\n`);
	const names = placeNamesFiles();
	mkdirSync(GEONAMES_FIXTURES, { recursive: true });
	writeFileSync(join(GEONAMES_FIXTURES, "BE.txt"), names.extract);
	writeFileSync(join(GEONAMES_FIXTURES, "BE-alternatenames.txt"), names.alternateNames);
}

if (import.meta.main) {
	writeBeFixtures();
	console.log(`Belgian fixtures written to ${BE_FIXTURES}`);
}
