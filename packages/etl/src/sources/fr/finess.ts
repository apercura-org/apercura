/**
 * FINESS+ "Structures" (ANS): one large JSON document (gzip) with the legal
 * entities (`pmej`) and their geographic establishments (`pmej[].ege[]`).
 * Closed establishments are included in the file: only open ones are kept.
 * Coordinates are published in WGS84 (`directionLatitude/Longitude`).
 */
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { establishmentSlug, formatStreetText, toE164Fr } from "@apercura/core";
import { JSONParser } from "@streamparser/json";
import { type CopyValue, openCopy } from "../../lib/copy";
import type { Sql } from "../../lib/db";
import { fetchJson } from "../../lib/files";

type DataGouvResource = {
	id: string;
	title: string;
	format: string | null;
	url: string;
	last_modified: string;
	type: string;
};

/**
 * Whether a resource URL read from the data.gouv.fr API may be downloaded:
 * HTTPS on data.gouv.fr or one of its subdomains (`static.data.gouv.fr`). The
 * URL comes from a third-party answer, so it is never trusted to point at an
 * internal address or another host.
 */
export function isDataGouvUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return (
			url.protocol === "https:" &&
			url.username === "" &&
			url.password === "" &&
			(url.port === "" || url.port === "443") &&
			(url.hostname === "data.gouv.fr" || url.hostname.endsWith(".data.gouv.fr"))
		);
	} catch {
		return false;
	}
}

/** Resolves the most recent daily JSON.gz resource of the FINESS+ dataset. */
export async function resolveLatestFinessUrl(datasetApiUrl: string): Promise<string> {
	const dataset = await fetchJson<{ resources: DataGouvResource[] }>(datasetApiUrl);
	const candidates = dataset.resources
		.filter(
			(resource) =>
				typeof resource.url === "string" &&
				isDataGouvUrl(resource.url) &&
				/json\.gz$/i.test(resource.url) &&
				/journalier/i.test(resource.title),
		)
		.sort((a, b) => b.last_modified.localeCompare(a.last_modified));
	const latest = candidates[0];
	if (!latest) throw new Error("No daily FINESS+ JSON.gz resource found on data.gouv.fr");
	return latest.url;
}

type Address = {
	numeroVoie?: string | null;
	typeVoie?: string | null;
	libelleVoie?: string | null;
	complementVoie?: string | null;
	complementPointGeographique?: string | null;
	lieuDit?: string | null;
	ligneQuatre?: string | null;
	ligneAcheminement?: string | null;
	cogCommune?: string | null;
	codePostal?: string | null;
	coordonneesGeographique?: {
		directionLatitude?: string | null;
		directionLongitude?: string | null;
	} | null;
};

type Establishment = {
	informationsGeneralesEGE?: {
		numFinessEge?: string | null;
		nomEgeLong?: string | null;
		nomEgeCourt?: string | null;
		dateFermeture?: string | null;
	};
	categorieentiteGeographiqueExercice?: string | null;
	adresse?: Address[];
	contact?: { telecom?: { telephone?: string | null } | null }[];
	etatObjet?: string | null;
};

type LegalEntity = { ege?: Establishment[] };

export const STG_FINESS_COLUMNS = [
	"finess_et",
	"name",
	"slug",
	"category_code",
	"commune_code",
	"postcode",
	"latitude",
	"longitude",
	"phone",
	"address_line",
	"address_complement",
	"city",
] as const;

const clean = (value: string | null | undefined) => {
	const trimmed = value?.replace(/\s+/g, " ").trim();
	return trimmed ? trimmed : null;
};

/** A postal box or a sorting code (`BP 132`, `CS 30001`, `TSA 10001`): not where anyone goes. */
const POSTAL_BOX = /^(?:BP|B\.P\.|CS|TSA|CP)\s*\d/i;

/**
 * The street line of an establishment's address, as people read it: FINESS+'s fourth line
 * (`62 AVENUE DE JASSERON`, the street type spelled out), else its number, type and street
 * name, in the case of a street name (`62 Avenue de Jasseron`). Null without a street.
 */
export function finessStreetLine(address: Address | undefined): string | null {
	const line =
		clean(address?.ligneQuatre) ??
		clean(
			[address?.numeroVoie, address?.complementVoie, address?.typeVoie, address?.libelleVoie]
				.map(clean)
				.filter(Boolean)
				.join(" "),
		);
	return line ? formatStreetText(line) || null : null;
}

/**
 * What else locates the place: a building or a site's name (`complementPointGeographique`), a
 * lieu-dit; never a postal box, which is no place.
 */
export function finessAddressComplement(address: Address | undefined): string | null {
	const parts = [clean(address?.complementPointGeographique), clean(address?.lieuDit)].filter(
		(part): part is string => part !== null && !POSTAL_BOX.test(part),
	);
	const text = [...new Set(parts)].join(", ");
	return text ? formatStreetText(text) || null : null;
}

/** The town of the address (`ligneAcheminement`), without a CEDEX and its number. */
export function finessCity(address: Address | undefined): string | null {
	const city = clean(address?.ligneAcheminement?.replace(/\s+CEDEX(?:\s+\d+)?\s*$/i, ""));
	return city ? formatStreetText(city) || null : null;
}

const coordinate = (value: string | null | undefined, min: number, max: number) => {
	const number = Number(value);
	return value && Number.isFinite(number) && number >= min && number <= max ? String(number) : null;
};

/** Maps an establishment to a staging row, or null when it is closed. */
export function finessRow(establishment: Establishment): CopyValue[] | null {
	const info = establishment.informationsGeneralesEGE;
	const finessEt = clean(info?.numFinessEge);
	if (!finessEt || establishment.etatObjet !== "A" || clean(info?.dateFermeture)) return null;
	const name = formatStreetText(clean(info?.nomEgeLong) ?? clean(info?.nomEgeCourt) ?? "") || null;
	const address = establishment.adresse?.[0];
	const coords = address?.coordonneesGeographique;
	return [
		finessEt,
		name,
		establishmentSlug(name ?? "", finessEt),
		clean(establishment.categorieentiteGeographiqueExercice),
		clean(address?.cogCommune),
		clean(address?.codePostal),
		coordinate(coords?.directionLatitude, -90, 90),
		coordinate(coords?.directionLongitude, -180, 180),
		toE164Fr(establishment.contact?.[0]?.telecom?.telephone),
		finessStreetLine(address),
		finessAddressComplement(address),
		finessCity(address),
	];
}

async function isGzip(path: string): Promise<boolean> {
	const handle = await open(path, "r");
	try {
		const buffer = Buffer.alloc(2);
		await handle.read(buffer, 0, 2, 0);
		return buffer[0] === 0x1f && buffer[1] === 0x8b;
	} finally {
		await handle.close();
	}
}

/** Streams the FINESS+ document into `directory.stg_finess` (open establishments only). */
export async function loadFiness(sql: Sql, path: string): Promise<{ total: number; open: number }> {
	const writer = await openCopy(sql, "directory.stg_finess", STG_FINESS_COLUMNS);
	const parser = new JSONParser({ paths: ["$.pmej.*"], keepStack: false });
	const pending: CopyValue[][] = [];
	let total = 0;
	parser.onValue = ({ value }) => {
		for (const establishment of (value as LegalEntity).ege ?? []) {
			total++;
			const row = finessRow(establishment);
			if (row) pending.push(row);
		}
	};
	const input = createReadStream(path, { highWaterMark: 1 << 20 });
	const stream = (await isGzip(path)) ? input.pipe(createGunzip()) : input;
	let open = 0;
	try {
		for await (const chunk of stream) {
			parser.write(chunk as Uint8Array);
			for (const row of pending) await writer.write(row);
			open += pending.length;
			pending.length = 0;
		}
		if (!parser.isEnded) parser.end();
	} finally {
		await writer.end();
	}
	return { total, open };
}
