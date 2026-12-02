/**
 * The SYNTHETIC fixtures of the Länder's care homes', hospices' and Berlin's pharmacies' lists
 * (#327), written by `generate-de.ts` beside the directory and the other pharmacy lists, each in
 * its source's exact format: NRW's Heimfinder (GeoJSON in longitude and latitude, as the Kreis
 * Viersen's OGC API serves it), Berlin's care homes, hospices and pharmacies (GeoJSON of the GDI
 * Berlin's WFS, ETRS89 / UTM 33N, the pharmacies as MultiPoints), Brandenburg's Pflegefonds list
 * (a CSV with a byte-order mark, `;`, no header), Hamburg's care homes (GeoJSON, UTM 32N) and
 * Thuringia's care homes and hospices (point shapefiles in ZIPs, UTM 32N).
 *
 * Every facility is made up (Beispiel, Muster, Fiktiv, Probe…), and so are the contact persons,
 * e-mail addresses and operators each row carries, so the tests can check they are never
 * stored. Never commit real rows. Deterministic.
 */
import { writeDbf, writeShpPoints } from "../src/lib/shapefile";
import { utmToLonLat } from "../src/lib/utm";
import { writeStoredZip } from "../src/lib/zip";

/** One facility of a care list, a pharmacy of Berlin's. */
export type DeListCase = {
	name: string;
	street: string;
	number: string;
	postcode: string;
	town: string;
	phone: string;
	lon: number;
	lat: number;
	/** The list's kind or sector (Brandenburg's sector, Thuringia's `art`, Berlin's type). */
	kind?: string;
	/** Berlin's IK, NRW's OBJECTID. */
	id?: string;
};

export type DeListSet = {
	nrw: DeListCase[];
	berlinHomes: DeListCase[];
	berlinHospices: DeListCase[];
	brandenburg: DeListCase[];
	hamburg: DeListCase[];
	thuringiaHomes: DeListCase[];
	thuringiaHospices: DeListCase[];
	berlinPharmacies: DeListCase[];
};

const at = (
	name: string,
	fields: Partial<DeListCase> & Pick<DeListCase, "town" | "postcode" | "lon" | "lat">,
): DeListCase => ({ name, street: "Musterweg", number: "1", phone: "", ...fields });

const BB_STATIONARY = "Stationäre/teilstationäre Pflegeeinrichtung";
const BB_AMBULANT = "Ambulante Pflegeeinrichtung";

/** Places of the fixture's Gemeinden: town, postcode, centre. */
const KOELN = { town: "Köln", postcode: "50667", lon: 6.9583, lat: 50.9414 };
const BERLIN = { town: "Berlin", postcode: "10178", lon: 13.4055, lat: 52.5177 };
const POTSDAM = { town: "Potsdam", postcode: "14469", lon: 13.0536, lat: 52.4004 };
const HAMBURG = { town: "Hamburg", postcode: "20038", lon: 9.997, lat: 53.5507 };
const JENA = { town: "Jena", postcode: "07743", lon: 11.5918, lat: 50.93 };
const WEIMAR = { town: "Weimar", postcode: "99423", lon: 11.3297, lat: 50.9808 };
const ERFURT = { town: "Erfurt", postcode: "99084", lon: 11.0272, lat: 50.9771 };

const filler = (count: number, make: (index: number) => DeListCase): DeListCase[] =>
	Array.from({ length: count }, (_, index) => make(index));

const spread = (base: { lon: number; lat: number }, index: number) => ({
	lon: Math.round((base.lon + (index % 10) * 0.001) * 1e6) / 1e6,
	lat: Math.round((base.lat + Math.floor(index / 10) * 0.001) * 1e6) / 1e6,
});

const pad = (index: number) => String(index + 1).padStart(3, "0");

/** The named facilities the tests and the end-to-end specs look for. */
export const DE_NAMED_LISTS: DeListSet = {
	nrw: [
		at("Seniorenzentrum Beispielhof", {
			...KOELN,
			street: "Beispielhofstr. 5",
			number: "",
			phone: "0221-9999100",
			id: "90001",
		}),
		// The home's short-term care, an entry of its own at the same address: one page.
		at("Seniorenzentrum Beispielhof Kurzzeitpflege", {
			...KOELN,
			street: "Beispielhofstr. 5",
			number: "",
			phone: "0221-9999100",
			id: "90002",
		}),
		// Written with HTML entities, as the Heimfinder writes them.
		at("Haus M&uuml;sterberg gGmbH", {
			...KOELN,
			street: "M&uuml;sterweg 12",
			number: "",
			phone: "0221 9999101",
			lat: 50.9444,
			id: "90003",
		}),
	],
	berlinHomes: [
		at('Pflegewohnheim "Am Fiktivpark"', {
			...BERLIN,
			street: "Fiktivparkstraße 3",
			number: "",
			postcode: "10117",
			id: "509990001",
			kind: "PVOLL",
		}),
	],
	berlinHospices: [
		at("Hospiz Musterhaus", {
			...BERLIN,
			street: "Musterhausweg 7",
			number: "",
			postcode: "10115",
			lat: 52.5277,
			id: "469990001",
			kind: "HOSPZ",
		}),
	],
	brandenburg: [
		at("Seniorenheim Musterfeld", {
			...POTSDAM,
			street: "Musterfeldstr.",
			number: "4",
			kind: BB_STATIONARY,
		}),
		// A sole trader: the owner's name is no part of the facility's.
		at("Pflegeheim Probehaus Inh. Max Mustermann", {
			...POTSDAM,
			street: "Probestraße",
			number: "9",
			kind: BB_STATIONARY,
		}),
		at("Kurzzeitpflege am Fiktivsee", {
			...POTSDAM,
			town: "Zeestow OT Brieselang",
			postcode: "14656",
			street: "Seeweg",
			number: "2",
			kind: BB_STATIONARY,
		}),
		// A day-care centre, an ambulant service and a hospital: no care homes.
		at("Tagespflege Beispielsonne", { ...POTSDAM, street: "Sonnenweg", kind: BB_STATIONARY }),
		at("Ambulanter Pflegedienst Fiktiv Inh. Erika Musterfrau", {
			...POTSDAM,
			street: "Dienstweg",
			kind: BB_AMBULANT,
		}),
		at("Klinikum Fiktivstadt", { ...POTSDAM, street: "Klinikweg", kind: "Krankenhaus" }),
	],
	hamburg: [
		at("Haus Beispielblick GmbH", {
			...HAMBURG,
			street: "Beispielblick 21",
			number: "",
			postcode: "22301",
			phone: "040-9999200",
		}),
	],
	thuringiaHomes: [
		at("AWO Seniorenheim Probetal", {
			...ERFURT,
			street: "Probetalstraße 8",
			number: "",
			phone: "0361 9999300",
		}),
	],
	thuringiaHospices: [
		at("Hospiz am Musterberg", {
			...WEIMAR,
			street: "Musterberg",
			number: "3",
			kind: "Stationäre Hospizangebote",
		}),
		at("Ambulanter Hospizdienst Probe", {
			...JENA,
			street: "Probegasse",
			number: "5",
			kind: "Ambulante Hospizarbeit",
		}),
		// A hospital's palliative ward and a self-help group: no hospices.
		at("Palliativstation Klinikum Beispiel", {
			...ERFURT,
			street: "Klinikweg",
			number: "1",
			kind: "Palliativstation",
		}),
		at("Selbsthilfegruppe Fiktiv", { ...JENA, street: "Gruppenweg", kind: "Selbsthilfegruppen" }),
	],
	berlinPharmacies: [
		at("Fiktiv-Apotheke am Gendarmenmarkt", {
			...BERLIN,
			street: "Markgrafenstraße",
			number: "9",
			postcode: "10117",
			lon: 13.3931,
			lat: 52.5136,
		}),
	],
};

export const DE_LISTS: DeListSet = {
	nrw: [
		...DE_NAMED_LISTS.nrw,
		...filler(110, (index) =>
			at(`Probe-Seniorenhaus ${pad(index)}`, {
				...KOELN,
				...spread(KOELN, index),
				street: `Probering ${index + 1}`,
				number: "",
				phone: `0221-97${String(10_000 + index)}`,
				id: String(91_000 + index),
			}),
		),
		// A day-care centre the Heimfinder may list: no care home.
		at("Tagespflege Fiktivgarten", { ...KOELN, street: "Gartenweg 1", number: "", id: "99999" }),
	],
	berlinHomes: [
		...DE_NAMED_LISTS.berlinHomes,
		...filler(55, (index) =>
			at(`Muster-Pflegeheim ${pad(index)}`, {
				...BERLIN,
				...spread(BERLIN, index),
				street: `Musterallee ${index + 10}`,
				number: "",
				id: String(509_991_000 + index),
				kind: "PVOLL",
			}),
		),
	],
	berlinHospices: [
		...DE_NAMED_LISTS.berlinHospices,
		...filler(7, (index) =>
			at(`Fiktiv-Hospiz ${pad(index)}`, {
				...BERLIN,
				...spread(BERLIN, index + 60),
				street: `Hospizweg ${index + 1}`,
				number: "",
				id: String(469_991_000 + index),
				kind: "HOSPZ",
			}),
		),
	],
	brandenburg: [
		...DE_NAMED_LISTS.brandenburg,
		...filler(55, (index) =>
			at(`Beispiel-Seniorenresidenz ${pad(index)}`, {
				...POTSDAM,
				street: "Residenzweg",
				number: String(index + 1),
				kind: BB_STATIONARY,
			}),
		),
		...filler(50, (index) =>
			at(`Häusliche Pflege Probe ${pad(index)}`, {
				...POTSDAM,
				street: "Pflegeweg",
				number: String(index + 1),
				kind: BB_AMBULANT,
			}),
		),
	],
	hamburg: [
		...DE_NAMED_LISTS.hamburg,
		...filler(35, (index) =>
			at(`Fiktiv-Seniorendomizil ${pad(index)}`, {
				...HAMBURG,
				...spread(HAMBURG, index),
				street: `Domizilweg ${index + 1}`,
				number: "",
				postcode: "22301",
				phone: `040-97${String(20_000 + index)}`,
			}),
		),
	],
	thuringiaHomes: [
		...DE_NAMED_LISTS.thuringiaHomes,
		...filler(55, (index) =>
			at(`Probe-Altenheim ${pad(index)}`, {
				...(index % 2 === 0 ? JENA : WEIMAR),
				...spread(index % 2 === 0 ? JENA : WEIMAR, index + 30),
				street: `Altenheimweg ${index + 1}`,
				number: "",
				phone: `03641 97${String(30_000 + index)}`,
			}),
		),
	],
	thuringiaHospices: [
		...DE_NAMED_LISTS.thuringiaHospices,
		...filler(45, (index) =>
			at(`Ambulanter Hospizdienst Muster ${pad(index)}`, {
				...JENA,
				...spread(JENA, index + 70),
				street: "Hospizgasse",
				number: String(index + 1),
				kind: "Ambulante Hospizarbeit",
			}),
		),
	],
	berlinPharmacies: [
		...DE_NAMED_LISTS.berlinPharmacies,
		...filler(55, (index) =>
			at(`Beispiel-Apotheke Berlin ${pad(index)}`, {
				...BERLIN,
				...spread(BERLIN, index + 20),
				street: "Apothekenstraße",
				number: String(index + 1),
				postcode: "10178",
			}),
		),
	],
};

/** Longitude and latitude to a UTM zone (Newton's method over the inverse): fixtures only. */
export function toUtm(longitude: number, latitude: number, zone: number): { x: number; y: number } {
	const meridian = zone * 6 - 183;
	let x = 500_000 + (longitude - meridian) * 70_000;
	let y = latitude * 111_000;
	for (let step = 0; step < 30; step++) {
		const here = utmToLonLat(x, y, zone);
		const dx = utmToLonLat(x + 1, y, zone);
		const dy = utmToLonLat(x, y + 1, zone);
		const a = dx.longitude - here.longitude;
		const b = dy.longitude - here.longitude;
		const c = dx.latitude - here.latitude;
		const d = dy.latitude - here.latitude;
		const ex = longitude - here.longitude;
		const ey = latitude - here.latitude;
		const det = a * d - b * c;
		x += (d * ex - b * ey) / det;
		y += (a * ey - c * ex) / det;
	}
	return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

const street = (row: DeListCase) => [row.street, row.number].filter(Boolean).join(" ");

/** NRW's Heimfinder, as the Kreis Viersen's OGC API Features serves it. */
export function nrwCollection(rows: readonly DeListCase[]): object {
	return {
		type: "FeatureCollection",
		numberMatched: rows.length,
		numberReturned: rows.length,
		features: rows.map((row, index) => ({
			type: "Feature",
			id: index + 1,
			geometry: { type: "Point", coordinates: [row.lon, row.lat] },
			properties: {
				OBJECTID: Number(row.id ?? 90_000 + index),
				ansprechpartner: "Fiktiva Kontaktperson",
				bild_gross: null,
				bild_klein: null,
				email: "kontakt.person@example.test",
				fax: "0221-0000000",
				fid: index + 1,
				freie_gesamtplaetze: 2,
				freie_kurzzeitpflegeplaetze: 0,
				freie_langzeitpflegeplaetze: 2,
				hinweis: "",
				name: row.name,
				ort: row.town,
				plz: row.postcode,
				strasse: street(row),
				telefon: row.phone,
				zeitstempel: "2026-11-23T10:00:00.000+01:00",
			},
		})),
	};
}

/** One of Berlin's care layers, as the GDI Berlin's WFS writes it (UTM 33N). */
export function berlinCareCollection(rows: readonly DeListCase[], layer: string): object {
	return {
		type: "FeatureCollection",
		features: rows.map((row, index) => {
			const { x, y } = toUtm(row.lon, row.lat, 33);
			return {
				type: "Feature",
				id: `${layer}.${index + 1}`,
				geometry: { type: "Point", coordinates: [x, y] },
				geometry_name: "geom",
				properties: {
					ik_nummer: row.id,
					einrichtung_name: row.name,
					gc_strasse: street(row),
					gc_plz: row.postcode,
					gc_ort: "Berlin",
					platzzahl: 80,
					traegername: "Fiktiv-Trägergesellschaft",
					traegerverband: "Probeverband",
					x_25833: String(x).replace(".", ","),
					y_25833: String(y).replace(".", ","),
					bez: "01",
					geo_id: "01V01",
					einrichtung_typ:
						row.kind === "HOSPZ" ? "Stationäre Hospize" : "Vollstationäre Pflegeeinrichtung",
					einrichtung_typ_kurz: row.kind,
				},
			};
		}),
		totalFeatures: rows.length,
		numberMatched: rows.length,
		numberReturned: rows.length,
		crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::25833" } },
	};
}

/** Berlin's pharmacies, as the GDI Berlin's WFS writes them (MultiPoints, UTM 33N). */
export function berlinPharmacyCollection(rows: readonly DeListCase[]): object {
	return {
		type: "FeatureCollection",
		features: rows.map((row, index) => {
			const { x, y } = toUtm(row.lon, row.lat, 33);
			return {
				type: "Feature",
				id: `apotheken.${index + 1}`,
				geometry: { type: "MultiPoint", coordinates: [[x, y]] },
				geometry_name: "geom",
				properties: {
					gc_id: `DEBE00FIKTIV${String(index).padStart(4, "0")}`,
					aponame: row.name,
					gc_strasse: row.street,
					gc_haus: row.number,
					gc_plz: row.postcode,
					gc_ortsteil: "Mitte",
				},
			};
		}),
		crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::25833" } },
	};
}

/** Hamburg's full-time care homes, as its WFS writes them in GeoJSON (UTM 32N). */
export function hamburgCollection(rows: readonly DeListCase[]): object {
	return {
		type: "FeatureCollection",
		features: rows.map((row) => {
			const { x, y } = toUtm(row.lon, row.lat, 32);
			return {
				type: "Feature",
				geometry: { type: "Point", coordinates: [x, y] },
				properties: {
					einrichtungsname: row.name,
					adresse: street(row),
					ort: `${row.postcode} ${row.town}`,
					...(row.phone ? { telefonnummer: row.phone } : {}),
					email: "leitung.person@example.test",
					link: "https://www.example.test",
					traeger: "Fiktiv Holding GmbH",
					plaetze: 90,
				},
			};
		}),
	};
}

/** Brandenburg's Pflegefonds list: UTF-8 with a byte-order mark, `;`, quoted where needed. */
export function brandenburgCareCsv(rows: readonly DeListCase[]): string {
	const quote = (value: string) =>
		/[;"\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
	const lines = rows.map((row) =>
		[row.name, row.street, row.number, row.postcode, row.town, row.kind ?? BB_STATIONARY]
			.map(quote)
			.join(";"),
	);
	// The list ends its lines with CRLF; the fixture with LF, as git stores it (the unit test reads
	// CRLF).
	return `\uFEFF${lines.join("\n")}\n`;
}

const PRJ_32 =
	'PROJCS["ETRS_1989_UTM_Zone_32N",GEOGCS["GCS_ETRS_1989",DATUM["D_ETRS_1989",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",9.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';

function shapefileZip(
	base: string,
	fields: { name: string; type: string; length: number }[],
	records: Record<string, string>[],
	rows: readonly DeListCase[],
): Buffer {
	const text = (name: string, value: string) => ({ name, data: Buffer.from(value, "utf8") });
	return writeStoredZip(
		[
			{ name: `${base}.dbf`, data: writeDbf(fields, records) },
			{
				name: `${base}.shp`,
				data: writeShpPoints(rows.map((row) => toUtm(row.lon, row.lat, 32))),
			},
			text(`${base}.cpg`, "UTF-8"),
			text(`${base}.prj`, PRJ_32),
		],
		{ deflate: true },
	);
}

/** Thuringia's care homes, with the operator's columns and e-mails the import never reads. */
export function thuringiaHomesArchive(rows: readonly DeListCase[]): Buffer {
	const names = [
		"gruppe2",
		"name",
		"plz",
		"ort",
		"strasse",
		"telefon",
		"email",
		"webseite",
		"traeger",
		"plz_t",
		"ort_t",
		"strasse_t",
		"telefon_t",
		"email_t",
	];
	const fields = names.map((name) => ({ name, type: "C", length: 120 }));
	const records = rows.map((row) => ({
		gruppe2: "Alteneinrichtung",
		name: row.name,
		plz: row.postcode,
		ort: row.town,
		strasse: street(row),
		telefon: row.phone,
		email: "vorname.nachname@example.test",
		webseite: "",
		traeger: "Fiktiv-Trägergesellschaft gGmbH",
		plz_t: "99084",
		ort_t: "Erfurt",
		strasse_t: "Trägerweg 1",
		telefon_t: "0361 0000000",
		email_t: "traeger@example.test",
	}));
	return shapefileZip("altenheime", fields, records, rows);
}

/** Thuringia's hospice list: hospices, palliative wards, self-help groups… (`art`). */
export function thuringiaHospicesArchive(rows: readonly DeListCase[]): Buffer {
	const names = [
		"name",
		"traeger",
		"art",
		"strasse",
		"hnr",
		"plz",
		"ort",
		"webseite",
		"ot",
		"zuinfo",
	];
	const fields = names.map((name) => ({ name, type: "C", length: 120 }));
	const records = rows.map((row) => ({
		name: row.name,
		traeger: "Fiktiv-Hospizverein e.V.",
		art: row.kind ?? "Ambulante Hospizarbeit",
		strasse: row.street,
		hnr: row.number,
		plz: row.postcode,
		ort: row.town,
		webseite: "https://www.example.test",
		ot: "",
		zuinfo: "",
	}));
	return shapefileZip("Hospize_TH", fields, records, rows);
}
