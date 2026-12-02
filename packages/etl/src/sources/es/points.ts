/**
 * The regional open lists that give REGCESS centres a point, each joined on a code the register
 * already carries, never on a name:
 * - Comunidad de Madrid, "Centros, servicios y establecimientos sanitarios" (daily, CC BY 4.0):
 *   `centro_nro_registro` is the register's regional code (`Código Autonómico del Centro`) of
 *   the community's hospitals and centres; points in ETRS89 / UTM 30N;
 * - Comunidad de Madrid, "Oficinas de farmacia" (weekly, CC BY 4.0): `CODIGO_NACIONAL_CCN` is
 *   the register's own centre code;
 * - Castilla y León, "Registro de centros sanitarios de Castilla y León" (monthly, CC BY 4.0):
 *   `no_de_registro` (`37-C22-0582`) is the regional code with its punctuation; points in WGS 84;
 * - Navarra, "Farmacias" of SITNA's facilities (CC BY 4.0, shapefile): `IDFARMACIA` (`F00242`)
 *   is the regional code;
 * - Catalonia, "Establiments sanitaris autoritzats" (pharmacies) and "Clíniques dentals
 *   autoritzades" (weekly, Llicència oberta d'ús d'informació – Catalunya): `Número registre`
 *   and `Codi del centre` (`F08020335`, `E25992740`) are the regional codes.
 *
 * Only the code, the point and the municipality are read: never a holder's name (`TITULARES`,
 * `titularidad`, `TITULAR`, `Titular`), a tax number (`NIF`) or a phone. The Catalan licence
 * forbids sub-licensing the data (docs/data-import.md, "Spain"): its points are shown on the
 * pages with the Generalitat's credit and date, and never put in an export under another licence.
 *
 * Checked before use (`./locate.ts`): the list's municipality is the register's, and a point
 * shared by more than twenty centres is a town's point, not an address.
 */
import { readFile } from "node:fs/promises";
import { readDbf, readShpPoints } from "../../lib/shapefile";
import { readQuotedRecords } from "../../lib/text";
import { utmToLonLat } from "../../lib/utm";
import { readZipEntries } from "../../lib/zip";
import { insideSpain } from "./cartociudad";
import type { EsSourceId } from "./types";

export const ES_POINT_LIST_IDS = [
	"es-madrid-centros",
	"es-madrid-farmacias",
	"es-cyl-centros",
	"es-navarra-farmacias",
	"es-cat-farmacies",
	"es-cat-dentals",
] as const;

export type EsPointListId = (typeof ES_POINT_LIST_IDS)[number];

/** How a list's rows find their centre: by the regional code or by the register's own code (CCN). */
export type EsPointJoin = "regional" | "ccn";

export type EsPointList = {
	/** File name in the work directory and in `--source-dir`. */
	file: string;
	url: string;
	/** The autonomous community whose centres it places (INE code). */
	community: string;
	/** The extracts whose rows it places. */
	extracts: readonly EsSourceId[];
	join: EsPointJoin;
	/** The catalogue's metadata, read for the date of the data when the file has none. */
	metadataUrl?: string;
};

export const ES_POINT_LISTS: Readonly<Record<EsPointListId, EsPointList>> = {
	"es-madrid-centros": {
		file: "madrid-centros.csv",
		url: "https://datos.comunidad.madrid/dataset/d8a0a444-adf5-4c04-8999-0eac3de52cb7/resource/2948b4da-8b39-42b7-b667-779a5284f39d/download/centros_servicios_establecimientos_sanitarios.csv",
		community: "13",
		extracts: ["regcess-c1", "regcess-c2"],
		join: "regional",
	},
	"es-madrid-farmacias": {
		file: "madrid-farmacias.csv",
		url: "https://datos.comunidad.madrid/dataset/2d682b1d-e2e8-4c6f-b902-7a3f108e2fb9/resource/904a161b-f339-4296-be61-1ae914494c89/download/oficinas_farmacia.csv",
		community: "13",
		extracts: ["regcess-e"],
		join: "ccn",
	},
	"es-cyl-centros": {
		file: "cyl-centros.csv",
		url: "https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/registro-de-centros-sanitarios-de-castilla-y-leon/exports/csv?delimiter=%3B",
		community: "07",
		extracts: ["regcess-c1", "regcess-c2"],
		join: "regional",
		metadataUrl:
			"https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/registro-de-centros-sanitarios-de-castilla-y-leon",
	},
	"es-navarra-farmacias": {
		file: "navarra-farmacias.zip",
		url: "https://idena.navarra.es/descargas/DOTACI_Sym_Farmacias.zip",
		community: "15",
		extracts: ["regcess-e"],
		join: "regional",
	},
	"es-cat-farmacies": {
		file: "cat-establiments.csv",
		url: "https://analisi.transparenciacatalunya.cat/api/views/nrmq-ytje/rows.csv?accessType=DOWNLOAD",
		community: "09",
		extracts: ["regcess-e"],
		join: "regional",
	},
	"es-cat-dentals": {
		file: "cat-dentals.csv",
		url: "https://analisi.transparenciacatalunya.cat/api/views/67jd-4x4g/rows.csv?accessType=DOWNLOAD",
		community: "09",
		extracts: ["regcess-c2"],
		join: "regional",
	},
};

/** One row of a list: the code it gives and its point. */
export type EsPoint = {
	list: EsPointListId;
	/** The regional code, folded (`esRegionalKey`), or the register's centre code (CCN). */
	code: string;
	longitude: number;
	latitude: number;
	/** The INE municipality code the list gives (`28079`), when it gives one. */
	municipalityCode: string | null;
	/** The municipality's name as the list writes it, when it gives no code. */
	municipalityName: string | null;
};

export type EsPointParse = {
	list: EsPointListId;
	lines: number;
	points: EsPoint[];
	/** Rows without a code or a point inside Spain. */
	unusable: number;
};

/**
 * A regional code as compared: capitals and digits only (`37-C22-0582` and `37C220582` are the
 * same code; `ch0001` is `CH0001`).
 */
export const esRegionalKey = (value: string) => value.toUpperCase().replace(/[^0-9A-Z]/g, "");

/** A decimal written with a comma or a point (`440267,13`). */
const decimal = (value: string | undefined) => {
	const text = (value ?? "").trim().replace(",", ".");
	return text === "" ? Number.NaN : Number(text);
};

/** The columns of a delimited file by header name; throws when one is missing. */
function columnsOf(header: string[], names: readonly string[], file: string): Map<string, number> {
	const normalized = header.map((name) => name.replace(/^﻿/, "").trim());
	const columns = new Map<string, number>();
	const missing: string[] = [];
	for (const name of names) {
		const index = normalized.indexOf(name);
		if (index < 0) missing.push(name);
		columns.set(name, index);
	}
	if (missing.length > 0) throw new Error(`${file}: no column ${missing.join(", ")}`);
	return columns;
}

/** Reads a delimited list: one point (or none) per record, by the columns it names. */
async function readDelimited(
	list: EsPointListId,
	path: string,
	delimiter: string,
	names: readonly string[],
	pointOf: (get: (name: string) => string) => Omit<EsPoint, "list"> | null,
): Promise<EsPointParse> {
	const result: EsPointParse = { list, lines: 0, points: [], unusable: 0 };
	let columns: Map<string, number> | null = null;
	for await (const { fields } of readQuotedRecords(path, delimiter)) {
		if (!columns) {
			columns = columnsOf(fields, names, ES_POINT_LISTS[list].file);
			continue;
		}
		if (fields.every((field) => field.trim() === "")) continue;
		result.lines++;
		const index = columns;
		const point = pointOf((name) => (fields[index.get(name) ?? -1] ?? "").trim());
		if (!point?.code || !insideSpain(point.longitude, point.latitude)) {
			result.unusable++;
			continue;
		}
		result.points.push({ list, ...point });
	}
	if (!columns) throw new Error(`${ES_POINT_LISTS[list].file}: no header`);
	return result;
}

/** A point of ETRS89 / UTM 30N (EPSG:25830) in degrees. */
const utm30 = (x: number, y: number) =>
	Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0 ? utmToLonLat(x, y, 30) : null;

/** A five-digit INE municipality code, or null. */
const ineCode = (value: string) => (/^\d{5}$/.test(value) ? value : null);

export async function parseMadridCentros(path: string): Promise<EsPointParse> {
	return readDelimited(
		"es-madrid-centros",
		path,
		";",
		[
			"centro_nro_registro",
			"municipio_nombre",
			"localizacion_coordenada_x",
			"localizacion_coordenada_y",
		],
		(get) => {
			const point = utm30(
				decimal(get("localizacion_coordenada_x")),
				decimal(get("localizacion_coordenada_y")),
			);
			if (!point) return null;
			return {
				code: esRegionalKey(get("centro_nro_registro")),
				...point,
				municipalityCode: null,
				municipalityName: get("municipio_nombre") || null,
			};
		},
	);
}

export async function parseMadridFarmacias(path: string): Promise<EsPointParse> {
	return readDelimited(
		"es-madrid-farmacias",
		path,
		";",
		[
			"CODIGO_NACIONAL_CCN",
			"MUNICIPIO_NOMBRE",
			"LOCALIZACION_COORDENADA_X",
			"LOCALIZACION_COORDENADA_Y",
		],
		(get) => {
			const point = utm30(
				decimal(get("LOCALIZACION_COORDENADA_X")),
				decimal(get("LOCALIZACION_COORDENADA_Y")),
			);
			const code = get("CODIGO_NACIONAL_CCN");
			if (!point || !/^\d{10}$/.test(code)) return null;
			return {
				code,
				...point,
				municipalityCode: null,
				municipalityName: get("MUNICIPIO_NOMBRE") || null,
			};
		},
	);
}

export async function parseCylCentros(path: string): Promise<EsPointParse> {
	return readDelimited("es-cyl-centros", path, ";", ["no_de_registro", "posicion"], (get) => {
		// `41.6521807, -4.728605`: latitude first.
		const [latitude, longitude] = get("posicion")
			.split(",")
			.map((part) => Number(part.trim()));
		if (latitude === undefined || longitude === undefined) return null;
		// The list's `localidad` is a locality, which may lie in another municipality's name:
		// not compared.
		return {
			code: esRegionalKey(get("no_de_registro")),
			longitude,
			latitude,
			municipalityCode: null,
			municipalityName: null,
		};
	});
}

/** Catalonia's lists: the code column, WGS 84 `Longitud`/`Latitud`, the INE `Codi municipi`. */
async function parseCatalan(
	list: "es-cat-farmacies" | "es-cat-dentals",
	path: string,
	codeColumn: string,
	keep: (get: (name: string) => string) => boolean,
): Promise<EsPointParse> {
	const extra = list === "es-cat-farmacies" ? ["Codi tipus establiment"] : [];
	return readDelimited(
		list,
		path,
		",",
		[codeColumn, "Codi municipi", "Longitud", "Latitud", ...extra],
		(get) => {
			if (!keep(get)) return null;
			return {
				code: esRegionalKey(get(codeColumn)),
				longitude: decimal(get("Longitud")),
				latitude: decimal(get("Latitud")),
				municipalityCode: ineCode(get("Codi municipi")),
				municipalityName: null,
			};
		},
	);
}

/** Catalonia's pharmacies (`F`): the other establishments (opticians, first-aid kits) are not read. */
export const parseCatFarmacies = (path: string) =>
	parseCatalan("es-cat-farmacies", path, "Número registre", (get) => {
		return get("Codi tipus establiment") === "F";
	});

export const parseCatDentals = (path: string) =>
	parseCatalan("es-cat-dentals", path, "Codi del centre", () => true);

/** Navarra's pharmacies: a zipped point shapefile (UTM 30N), its table in Windows-1252. */
export async function parseNavarraFarmacias(path: string): Promise<EsPointParse> {
	const list = "es-navarra-farmacias";
	const entries = readZipEntries(await readFile(path), (name) => /\.(dbf|shp)$/i.test(name));
	const dbf = entries.find((entry) => /\.dbf$/i.test(entry.name));
	const shp = entries.find((entry) => /\.shp$/i.test(entry.name));
	if (!dbf || !shp) throw new Error(`${ES_POINT_LISTS[list].file}: no .dbf or .shp`);
	const table = readDbf(dbf.data, { encoding: "windows-1252" });
	for (const name of ["IDFARMACIA", "CMUNICIPIO"]) {
		if (!table.fields.some((field) => field.name === name)) {
			throw new Error(`${ES_POINT_LISTS[list].file}: no column ${name}`);
		}
	}
	const shapes = readShpPoints(shp.data);
	if (shapes.length !== table.records.length) {
		throw new Error(
			`${ES_POINT_LISTS[list].file}: ${shapes.length} points, ${table.records.length} rows`,
		);
	}
	const result: EsPointParse = { list, lines: table.records.length, points: [], unusable: 0 };
	table.records.forEach((record, index) => {
		const shape = shapes[index];
		const point = shape ? utm30(shape.x, shape.y) : null;
		const code = esRegionalKey(record.IDFARMACIA ?? "");
		// `CMUNICIPIO` is the municipality's number within Navarra (`2`): INE `31002`.
		const number = (record.CMUNICIPIO ?? "").trim();
		if (!point || !code || !insideSpain(point.longitude, point.latitude)) {
			result.unusable++;
			return;
		}
		result.points.push({
			list,
			code,
			...point,
			municipalityCode: /^\d{1,3}$/.test(number) ? `31${number.padStart(3, "0")}` : null,
			municipalityName: null,
		});
	});
	return result;
}

/** Reads a list's file. Throws when it is not the list it should be (another file, a changed format). */
export function parseEsPointList(list: EsPointListId, path: string): Promise<EsPointParse> {
	switch (list) {
		case "es-madrid-centros":
			return parseMadridCentros(path);
		case "es-madrid-farmacias":
			return parseMadridFarmacias(path);
		case "es-cyl-centros":
			return parseCylCentros(path);
		case "es-navarra-farmacias":
			return parseNavarraFarmacias(path);
		case "es-cat-farmacies":
			return parseCatFarmacies(path);
		case "es-cat-dentals":
			return parseCatDentals(path);
	}
}
