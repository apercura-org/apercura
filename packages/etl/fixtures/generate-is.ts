/**
 * Generates the SYNTHETIC fixtures in `fixtures/is/`: the Icelandic Medicines Agency's two lists
 * as its API answers them (`lyfjastofnun-lyfjabudir.json`, every pharmacy with its branches in
 * `utibu`; `lyfjastofnun-laeknastodvar.json`, the medical centres), and GeoNames' Icelandic
 * extract and postal codes that `etl:places --country is` reads (`is-geonames.txt`,
 * `is-postcodes.txt`, `is-places-state.json`).
 *
 * Every place, street, phone, person and company is made up: names say they are examples
 * ("Dæmi", "Prófun"), phones are of the `4xx 9xxx` range no list uses here, ID numbers are
 * invalid on purpose. The fields the import must never read (the licence-holding pharmacist, the
 * fax, the e-mail, the company ID numbers) are filled with made-up values a test looks for. Some
 * entries are what the import must quarantine (no postcode) or skip (a duplicate). Never commit
 * real rows. Deterministic: the same files on every run. Run with
 * `bun run --cwd packages/etl fixtures:is`.
 *
 * The municipalities, a few localities and postcodes are GeoNames' public names, codes and
 * points (CC BY 4.0).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const IS_FIXTURES = join(import.meta.dirname, "is");

/** The day the fixtures' places are said to be read. */
export const IS_FIXTURE_PLACES_DATE = "2026-12-01";

/** The name of the licence holder every fixture pharmacy gives: a test checks it is never stored. */
export const IS_FIXTURE_PHARMACIST = "Jóna Dæmadóttir";

/** GeoNames' second-level divisions: id, name, latitude, longitude, region, code, population. */
const MUNICIPALITIES: [string, string, number, number, string, string, number][] = [
	["3413831", "Reykjavíkurborg", 64.12109, -21.8264, "39", "0000", 0],
	["3415215", "Kópavogsbær", 64.09844, -21.86795, "39", "1000", 0],
	["3417190", "Garðabær", 64.05365, -21.8569, "39", "1300", 0],
	["3416708", "Hafnarfjarðarkaupstaður", 64.02235, -21.9606, "39", "1400", 0],
	["3426211", "Reykjanesbær", 63.92397, -22.59951, "43", "2000", 0],
	["3418655", "Akraneskaupstaður", 64.3241, -22.04373, "45", "3000", 0],
	["3415669", "Ísafjarðarbær", 66.07586, -23.12794, "44", "4200", 0],
	["3412697", "Tálknafjarðarhreppur", 65.61667, -23.88333, "44", "4604", 0],
	["3426215", "Vesturbyggð", 65.55404, -23.4652, "44", "4607", 0],
	["3345263", "Sveitarfélagið Skagafjörður", 65.50018, -19.44566, "41", "5200", 0],
	["2633275", "Akureyrarkaupstaður", 65.6457, -18.20646, "40", "6000", 0],
	["9192054", "Norðurþing", 66.02432, -16.43541, "40", "6100", 0],
	["12504084", "Múlaþing", 65.28664, -14.52352, "38", "7400", 5020],
	["3345272", "Sveitarfélagið Hornafjörður", 64.26772, -16.0204, "38", "7708", 0],
	["3426218", "Sveitarfélagið Árborg", 63.88707, -21.04554, "42", "8200", 0],
];

/** GeoNames' populated places: id, name, latitude, longitude, code, region, municipality, population. */
const LOCALITIES: [string, string, number, number, string, string, string, number][] = [
	["3413829", "Reykjavík", 64.13548, -21.89541, "PPLC", "39", "0000", 118918],
	["3415212", "Kópavogur", 64.11234, -21.91298, "PPL", "39", "1000", 40040],
	["3417195", "Garðabær", 64.08865, -21.92298, "PPL", "39", "1300", 11421],
	["3417972", "Álftanes", 64.1, -22.01667, "PPL", "39", "1300", 2484],
	["3416706", "Hafnarfjörður", 64.0671, -21.93774, "PPL", "39", "1400", 31525],
	["8644037", "Reykjanesbær", 63.99813, -22.56111, "PPL", "43", "2000", 19724],
	["3418653", "Akranes", 64.32179, -22.0749, "PPLA2", "45", "3000", 7411],
	["3415667", "Ísafjörður", 66.07475, -23.13498, "PPLA", "44", "4200", 2736],
	["3412173", "Patreksfjörður", 65.59783, -23.99596, "PPL", "44", "4607", 720],
	["8643899", "Talknafjordur", 65.62648, -23.8246, "PPL", "44", "4604", 275],
	["2627309", "Sauðárkrókur", 65.74611, -19.63944, "PPLA", "41", "5200", 2614],
	["2633274", "Akureyri", 65.68353, -18.0878, "PPLA", "40", "6000", 19219],
	["2629833", "Norðurþing", 66.04148, -17.33834, "PPL", "40", "6100", 3234],
	["2627642", "Raufarhöfn", 66.45429, -15.9511, "PPL", "40", "6100", 188],
	["2632132", "Egilsstaðir", 65.26687, -14.39485, "PPLA", "38", "7400", 2572],
	["2627140", "Seyðisfjörður", 65.26008, -14.00577, "PPL", "38", "7400", 676],
	["2630299", "Höfn", 64.25388, -15.21212, "PPL", "38", "7708", 1690],
	["3413604", "Selfoss", 63.93311, -20.99712, "PPLA", "42", "8200", 9000],
	["3417528", "Eyrarbakki", 63.86323, -21.14915, "PPL", "42", "8200", 531],
];

/** GeoNames' postal codes: postcode, post town as GeoNames writes it, latitude, longitude. */
const POSTCODES: [string, string, number, number][] = [
	["101", "Reykjavík - 1", 64.1355, -21.8954],
	["105", "Reykjavík - 5", 64.1355, -21.8954],
	["108", "Reykjavík - 8", 64.1355, -21.8954],
	["110", "Reykjavík - 10", 64.1355, -21.8954],
	["200", "Kópavogi", 64.1123, -21.913],
	["201", "Kópavogi", 64.1123, -21.913],
	["203", "Kópavogi", 64.1123, -21.913],
	["210", "Garðabæ", 64.0887, -21.923],
	["225", "Álftanesi", 64.1, -22.0167],
	["220", "Hafnarfirði", 64.0671, -21.9377],
	["221", "Hafnarfirði", 64.0671, -21.9377],
	["230", "Reykjanesbæ", 63.9981, -22.5611],
	["260", "Reykjanesbæ", 63.9981, -22.5611],
	["300", "Akranesi", 64.3218, -22.0749],
	["400", "Ísafirði", 66.0747, -23.135],
	["450", "Patreksfirði", 65.5978, -23.996],
	["460", "Tálknafirði", 65.6265, -23.8246],
	["500", "Stað", 65.1439, -21.0593],
	["550", "Sauðárkróki", 65.7461, -19.6394],
	["600", "Akureyri", 65.6835, -18.0878],
	["603", "Akureyri", 65.6835, -18.0878],
	["640", "Húsavík", 66.0415, -17.3383],
	["675", "Raufarhöfn", 66.4543, -15.9511],
	["700", "Egilsstöðum", 65.2669, -14.3948],
	["710", "Seyðisfirði", 65.2601, -14.0058],
	["780", "Höfn í Hornafirði", 64.2539, -15.2121],
	["800", "Selfossi", 63.9331, -20.9971],
	["820", "Eyrarbakka", 63.8632, -21.1491],
];

/** The post town the agency's list writes after a postcode: mostly the nominative, some datives. */
const LIST_TOWNS: Readonly<Record<string, string>> = {
	"101": "Reykjavík",
	"105": "Reykjavík",
	"108": "Reykjavík",
	"110": "Reykjavík",
	"200": "Kópavogur",
	"201": "Kópavogur",
	"203": "Kópavogi",
	"210": "Garðabær",
	"225": "Álftanes",
	"220": "Hafnarfjörður",
	"221": "Hafnarfirði",
	"230": "Reykjanesbær",
	"260": "Reykjanesbæ",
	"300": "Akranes",
	"400": "Ísafjörður",
	"450": "Patreksfjörður",
	"460": "Tálknafjörður",
	"550": "Sauðárkrókur",
	"600": "Akureyri",
	"603": "Akureyri",
	"640": "Húsavík",
	"675": "Raufarhöfn",
	"700": "Egilsstaðir",
	"710": "Seyðisfjörður",
	"780": "Höfn í Hornafirði",
	"800": "Selfossi",
	"820": "Eyrarbakki",
};

/** The postcodes a pharmacy of the fixtures stands at (every town of `LIST_TOWNS`). */
const PHARMACY_POSTCODES = Object.keys(LIST_TOWNS);

const STREETS = [
	"Dæmagata",
	"Prófunarvegur",
	"Sýnishornsstræti",
	"Tilraunatorg",
	"Uppdiktuð braut",
];

const CHAINS = ["Dæmaapótek", "Prófunarlyf", "Sýnisapótekið", "Apótek Dæmis"];

/** A made-up phone of the fixtures' own range: seven digits, `4xx 9xxx`. */
const phone = (index: number) =>
	`4${String(10 + (index % 80)).padStart(2, "0")} 9${String(index).padStart(3, "0")}`;

type Entry = Record<string, unknown>;

/** The fields every entry of the list gives that the import never reads. */
const unread = (index: number): Entry => ({
	fax: phone(500 + index),
	netfang: `daemi${index}@example.invalid`,
	kennitala: "000000-0000",
});

/**
 * The pharmacies' list: 66 pharmacies over the fixture's postcodes, every fourth with one or two
 * branches in classes A, B and C, an entry without a postcode (quarantined) and a pharmacy listed
 * twice (skipped).
 */
export function pharmacies(): Entry[] {
	const entries: Entry[] = [];
	for (let index = 0; index < 66; index++) {
		const postcode = PHARMACY_POSTCODES[index % PHARMACY_POSTCODES.length] ?? "101";
		const town = LIST_TOWNS[postcode] ?? "Reykjavík";
		const chain = CHAINS[index % CHAINS.length] ?? "Dæmaapótek";
		const name = `${chain} ${town} ${index + 1}`;
		const street = (offset: number) =>
			`${STREETS[(index + offset) % STREETS.length]} ${((index * 7 + offset) % 90) + 1}`;
		const branches: Entry[] = [];
		if (index % 4 === 1) {
			const count = index % 8 === 1 ? 2 : 1;
			for (let branch = 0; branch < count; branch++) {
				const branchPostcode =
					PHARMACY_POSTCODES[(index * 3 + branch * 5 + 7) % PHARMACY_POSTCODES.length] ?? "780";
				const branchTown = LIST_TOWNS[branchPostcode] ?? "Höfn í Hornafirði";
				const kind = ["A", "B", "C"][(index + branch) % 3];
				branches.push({
					nafn: `${name} - lyfjaútibú ${kind} ${branchTown}`,
					gotuheiti: street(branch + 1),
					postnumer: branchPostcode,
					poststod: branchTown,
					simi: index % 9 === 0 ? null : phone(200 + index * 2 + branch),
					...unread(300 + index * 2 + branch),
					flokkur: `Lyfjaútibú ${kind}`,
				});
			}
		}
		entries.push({
			utibu: branches.length > 0 ? branches : null,
			nafn: name,
			gotuheiti1: street(0),
			postnumer: postcode,
			poststod: town,
			simi: index % 11 === 5 ? "-" : phone(index),
			...unread(index),
			lyfsoluleyfishafi: IS_FIXTURE_PHARMACIST,
			rekstraradili: `${chain} ehf.`,
			rek_Gotuheiti1: "Dæmagata 100",
			rek_Postnumer: "108",
			rek_Poststod: "Reykjavík",
			rek_Simi: phone(999),
			rek_Kennitala: "000000-0000",
			netverslun: index % 2 === 0 ? "Já" : "Nei",
		});
	}
	// A pharmacy without a postcode: quarantined.
	entries.push({
		utibu: null,
		nafn: "Dæmaapótek án póstnúmers",
		gotuheiti1: "Dæmagata 1",
		postnumer: null,
		poststod: "Reykjavík",
		simi: phone(900),
		...unread(900),
		lyfsoluleyfishafi: IS_FIXTURE_PHARMACIST,
	});
	// The first pharmacy again, spelled with other spaces: one place, skipped.
	entries.push({ ...entries[0], nafn: ` ${String(entries[0]?.nafn ?? "")}  `, utibu: null });
	return entries;
}

/** The medical centres' list: nine centres, one at a rural postcode no town of the fixture tells. */
export function medicalCentres(): Entry[] {
	const names = [
		"Dæmalæknastöðin ehf.",
		"Prófunarklíníkin ehf",
		"Læknasetur Dæmis ehf.",
		"Sýnislæknastofur Akureyrar ehf",
		"Dæmavaktin ehf.",
		"Prófunarskurðstofan ehf.",
		"Dæmamyndgreining ehf",
		"Læknastofur Prófunar slf.",
		"Sveitalæknastöð Dæmis ehf.",
	];
	const postcodes = ["104", "108", "109", "600", "103", "108", "101", "201", "500"];
	const towns = [
		"Reykjavík",
		"Reykjavík",
		"Reykjavík",
		"Akureyri",
		"Reykjavík",
		"Reykjavík",
		"Reykjavík",
		"Kópavogur",
		"Staður",
	];
	return names.map((nafn, index) => ({
		nafn,
		gotuheiti1: `${STREETS[index % STREETS.length]} ${index * 3 + 2}`,
		postnumer: postcodes[index],
		poststod: towns[index],
		simi: index === 4 ? `${phone(700 + index)}, 1770` : index === 6 ? null : phone(700 + index),
		fax: null,
		netfang: `laeknir${index}@example.invalid`,
		kennitala: "000000-0000",
		rekstraradili: null,
		rek_Gotuheiti1: null,
		rek_Postnumer: null,
		rek_Poststod: null,
		rek_Simi: null,
		rek_Kennitala: null,
	}));
}

function geonamesLine(
	id: string,
	name: string,
	latitude: number,
	longitude: number,
	featureClass: string,
	featureCode: string,
	admin1: string,
	admin2: string,
	population: number,
): string {
	return [
		id,
		name,
		name,
		"",
		latitude,
		longitude,
		featureClass,
		featureCode,
		"IS",
		"",
		admin1,
		admin2,
		"",
		"",
		population,
		"",
		"10",
		"Atlantic/Reykjavik",
		"2026-11-01",
	].join("\t");
}

function geonamesExtract(): string {
	return `${[
		...MUNICIPALITIES.map(([id, name, lat, lon, region, code, population]) =>
			geonamesLine(id, name, lat, lon, "A", "ADM2", region, code, population),
		),
		...LOCALITIES.map(([id, name, lat, lon, featureCode, region, code, population]) =>
			geonamesLine(id, name, lat, lon, "P", featureCode, region, code, population),
		),
	].join("\n")}\n`;
}

function postcodesFile(): string {
	return `${POSTCODES.map(([postcode, town, lat, lon]) =>
		["IS", postcode, town, "", "", "", "", "", "", lat, lon, "4"].join("\t"),
	).join("\n")}\n`;
}

/** Writes the fixture's files into `dir`, the lists given (all of them by default). */
export function writeIsFixtures(
	dir: string,
	lists: { pharmacies?: Entry[]; medicalCentres?: Entry[] } = {},
) {
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, "lyfjastofnun-lyfjabudir.json"),
		`${JSON.stringify(lists.pharmacies ?? pharmacies(), null, 1)}\n`,
	);
	writeFileSync(
		join(dir, "lyfjastofnun-laeknastodvar.json"),
		`${JSON.stringify(lists.medicalCentres ?? medicalCentres(), null, 1)}\n`,
	);
	writeFileSync(join(dir, "is-geonames.txt"), geonamesExtract());
	writeFileSync(join(dir, "is-postcodes.txt"), postcodesFile());
	writeFileSync(join(dir, "is-places-state.json"), `{ "date": "${IS_FIXTURE_PLACES_DATE}" }\n`);
}

if (import.meta.main) {
	writeIsFixtures(IS_FIXTURES);
	console.log(`Wrote the Icelandic fixtures to ${IS_FIXTURES}`);
}
