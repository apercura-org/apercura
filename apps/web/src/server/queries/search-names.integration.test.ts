/**
 * Names of establishments and facilities in the search (#214) against a real, migrated database
 * of its own (DATABASE_URL_TEST): the words of a kind ("Hôpital", "Presidio Ospedaliero",
 * "Centro de Salud") are not required, exact names rank first, pharmacies do not crowd the
 * hospitals out, an institution's proper name ("CHUV") finds its pages, the results page's
 * establishments are those of the place searched, and people's names stay as strict as #209
 * made them. Synthetic rows only, mirroring the names of the production audit; skipped when the
 * variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import {
	findEstablishments,
	practiceSitesNamed,
	searchPractitioners,
	suggestEstablishments,
	suggestPractitioners,
} from "./search";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("search by name (database)", () => {
	const isolated = isolatedDatabase("search_names");
	let sql: ReturnType<typeof postgres>;
	let counter = 0;

	const place = async (country: string, kind: string, code: string, name: string) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, postcodes, population)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${`${code}-${name}`.toLowerCase()},
				${kind === "department" ? code : code.slice(0, 2)}, '{}', 1000)
			RETURNING id
		`;
		return row?.id as number;
	};

	const site = async (
		placeId: number,
		name: string,
		options: { finessName?: string; slug?: string | null; kind?: string } = {},
	) => {
		counter += 1;
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, finess_name, slug, place_id)
			VALUES ('test', ${`s${counter}`}, ${options.kind ?? "hospital"}, ${name},
				${options.finessName ?? null}, ${options.slug === undefined ? `site-${counter}` : options.slug},
				${placeId})
			RETURNING id
		`;
		return row?.id as number;
	};

	/**
	 * A practitioner, or a facility of a facility market (its name as its last name, no first
	 * name), with a page and a search document, practising at `siteId`.
	 */
	const practitioner = async (
		lastName: string,
		firstName: string,
		options: {
			country?: string;
			siteId?: number;
			listing?: string;
			placeIds?: number[];
			/** The town its page prints (`payload.site.placeName`). */
			town?: string;
		} = {},
	) => {
		counter += 1;
		const country = options.country ?? "FR";
		const slug = `p-${counter}`;
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, slug, status
			) VALUES (
				${country}, 'TEST', ${slug}, ${firstName}, ${lastName}, ${firstName}, ${lastName}, '10',
				${slug}, 'active'
			)
			RETURNING id
		`;
		const id = row?.id as number;
		if (options.siteId) {
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${id}, ${options.siteId}, 'test', ${slug}, 'hospital')
			`;
		}
		await sql`
			INSERT INTO directory.practitioner_pages (practitioner_id, country, slug, payload, indexable, content_hash)
			VALUES (${id}, ${country}, ${slug}, '{}'::jsonb, true, ${slug})
		`;
		await sql`
			INSERT INTO directory.search_docs (practitioner_id, country, name_norm, listing_slug, place_ids,
				payload, indexable, content_hash)
			VALUES (${id}, ${country}, directory.name_norm(${lastName}, ${firstName}),
				${options.listing ?? "medecin-generaliste"}, ${options.placeIds ?? []},
				${sql.json({
					slug,
					firstName,
					lastName,
					site:
						options.siteId || options.town
							? { id: options.siteId ?? null, placeName: options.town ?? null }
							: null,
				})},
				true, ${slug})
		`;
		return id;
	};

	/** A facility of a facility market: a search document named as the facility. */
	const facility = (country: string, name: string, listing: string, town?: string) =>
		practitioner(name, "", { country, listing, ...(town ? { town } : {}) });

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		// A real search exposed this false positive: a centre not in the imported regions
		// must not be replaced by an unrelated pharmacy with the same distinctive name.
		await practitioner("Apoteket Exempel", "", { country: "SE", listing: "apoteken" });
		await practitioner("Apoteket Prov", "", { country: "SE", listing: "apoteken" });
		await practitioner("Prov vårdcentral", "", { country: "SE", listing: "vardcentraler" });

		// France: FINESS sites, under the directory's name and FINESS's.
		await place("FR", "department", "75", "Paris");
		const paris = await place("FR", "commune", "75056", "Paris");
		await place("FR", "department", "48", "Lozère");
		const mende = await place("FR", "commune", "48095", "Mende");
		const lyon = await place("FR", "commune", "69123", "Lyon");
		const lariboisiere = await site(paris, "APHP GH Saint-Louis Fernand-Widal Site Lariboisere", {
			slug: "hopital-lariboisiere-750100125",
		});
		await practitioner("Martin", "Anne", { siteId: lariboisiere });
		const mendeHospital = await site(mende, "CH Lozere", {
			finessName: "Centre Hospitalier de Mende",
			slug: "centre-hospitalier-de-mende-480780097",
		});
		await practitioner("Durand-Gerbal", "Claire", {
			siteId: mendeHospital,
			placeIds: [mende],
		});
		await practitioner("Durand", "Paul", { siteId: mendeHospital, placeIds: [mende] });
		const lyonHospital = await site(lyon, "Hôpital Edouard Herriot", {
			slug: "hopital-edouard-herriot-690781810",
		});
		await practitioner("Petit", "Luc", { siteId: lyonHospital });
		const mendeCentre = await site(mende, "Centre de Sante de Mende", {
			kind: "health_center",
			slug: "centre-de-sante-de-mende-480000001",
		});
		await practitioner("Robert", "Lea", { siteId: mendeCentre });
		// Establishments that only share a few letters with "kiné" (#352), and one it names.
		const grenoble = await place("FR", "commune", "38185", "Grenoble");
		const diatkine = await site(grenoble, "CMP Enfants Diatkine", { slug: "cmp-enfants-diatkine" });
		await practitioner("Bernard", "Jules", { siteId: diatkine });
		const kine = await site(grenoble, "Centre de Kinésithérapie du Drac", {
			kind: "health_center",
			slug: "centre-de-kinesitherapie-du-drac",
		});
		await practitioner("Leroy", "Ines", { siteId: kine });
		// People, for the rules #209 set.
		await practitioner("Kintz", "Anne");
		await practitioner("Martin", "Denise");
		await practitioner("Dupont", "Marie");

		// Spain, Italy, Switzerland: facilities are the search's documents.
		await facility("ES", "Hospital de Jarrio", "hospitales");
		await facility("ES", "Cons. Benasque", "centros-de-salud");
		await facility("ES", "Hospital Universitario La Paz - Hospital Infantil", "hospitales");
		await facility("ES", "Hospital Universitario La Paz - Cantoblanco", "hospitales");
		await facility("ES", "Hospital Universitario La Paz", "hospitales");
		await facility("ES", "Farmacia La Paz", "farmacias");
		await facility("IT", "Presidio Ospedaliero di Cles", "ospedali");
		await facility("IT", "Fondazione Policlinico Universitario A. Gemelli IRCCS", "ospedali");
		await facility("IT", "Ospedale Policlinico San Martino", "ospedali");
		for (let index = 1; index <= 7; index++) {
			await facility("IT", `Farmacia Gemelli ${index}`, "farmacie");
			await facility("IT", `Farmacia San Martino ${index}`, "farmacie");
		}
		await facility("CH", "Centre hospitalier universitaire vaudois", "spital");
		await facility("CH", "Hôpitaux Universitaires de Genève - Site Cluse-Roseraie", "spital");
		await facility(
			"CH",
			"Hôpitaux Universitaires de Genève - Site Belle-Idée",
			"psychiatrische-klinik",
		);
		await facility("CH", "Hugo Apotheke", "apotheke");

		// Synthetic names model the public audit: the hospital register may abbreviate the
		// institution, and a pharmacy may have a closer spelling of the hospital's name.
		await facility("CH", "HUG - Example Unit", "spital");
		await facility("IE", "Saint Example's Hospital", "hospitals");
		await facility("IE", "St Example's Late Night Pharmacy", "pharmacy");

		// Norway and Belgium (#352): a kind typed beside a name, as in production's audit.
		await facility("NO", "Stryn Tannklinikk", "tannklinikker", "Stryn");
		await facility("NO", "Stryn Omsorgssenter", "sykehjem", "Stryn");
		await facility("NO", "Stryn Tannlegekontor", "tannklinikker", "Stryn");
		await facility("NO", "Stryn Kommune Allmenn Legeteneste", "legekontorer", "Stryn");
		await facility("NO", "Vitusapotek Stryn", "apotek", "Stryn");
		await facility("NO", "Tannlegevakt Oslo S og Legevakt Oslo S", "legevakter", "Oslo");
		await facility("NO", "Oslo Universitetssykehus HF Oslo Legevakt", "legevakter", "Oslo");
		await facility("NO", "Oslo Kommune Helseetaten Legevakten i Oslo", "legevakter", "Oslo");
		await facility(
			"NO",
			"Legevakt med Hjemmebesøk, Online og Dropin Oslo",
			"legevakter",
			"Nittedal",
		);
		await facility("NO", "Oslo Tannlegesenter og Tannlegevakt", "tannklinikker", "Oslo");
		for (const home of ["WZC Militza Gent", "Rh WZC Domino Gent", "WZC Zonnebloem Gent"]) {
			await facility("BE", home, "woonzorgcentra", "Gent");
		}
		await facility("BE", "WZC Zuiderlicht Gent", "woonzorgcentra", "Gent");
		await facility("BE", "AZ Sint-Lucas Gent", "ziekenhuizen", "Gent");
		await facility("BE", "Universitair Ziekenhuis Gent", "ziekenhuizen", "Gent");
		await facility(
			"BE",
			"Leuven- team Volwassenen en Ouderen",
			"geestelijke-gezondheidszorg",
			"Leuven",
		);
		await facility(
			"BE",
			"CGG PassAnt, vestigingsplaats Leuven",
			"geestelijke-gezondheidszorg",
			"Leuven",
		);
		for (const [campus, town] of [
			["Stadscampus", "Leuven"],
			["Pellenberg", "Lubbeek"],
			["Gasthuisberg", "Leuven"],
		] as const) {
			await facility(
				"BE",
				`Universitaire Ziekenhuizen van de K.U.Leuven, Campus ${campus}`,
				"ziekenhuizen",
				town,
			);
		}

		// Estonia and Poland (#288): institutions named by a word that also names their kind.
		await facility("EE", "Põhja-Eesti Regionaalhaigla", "haiglad");
		await facility("EE", "Tartu Ülikooli Kliinikum", "haiglad");
		await facility("EE", "Ida-Viru Keskhaigla", "haiglad");
		await facility("PL", "MEDYCZNE LABORATORIUM DIAGNOSTYKA", "diagnostyka");
		await facility("PL", "Laboratorium Analiz Medycznych", "diagnostyka");

		// Slovenia (#288): doctors at a health centre with no page of its own.
		const tolmin = await place("SI", "commune", "128", "Tolmin");
		const zdTolmin = await site(tolmin, "Zdravstveni dom Tolmin", {
			slug: null,
			kind: "health_center",
		});
		const privateTolmin = await site(tolmin, "Zasebna ambulanta Tolmin", {
			slug: null,
			kind: "office",
		});
		await practitioner("Novak", "Ana", { country: "SI", siteId: zdTolmin, placeIds: [tolmin] });
		await practitioner("Kranjc", "Luka", { country: "SI", siteId: zdTolmin, placeIds: [tolmin] });
		await practitioner("Zupan", "Eva", {
			country: "SI",
			siteId: privateTolmin,
			placeIds: [tolmin],
		});
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	const names = async (query: string, country: string, limit = 6) =>
		(await suggestPractitioners(query, limit, country)).map((row) => row.lastName);

	it("finds an establishment without the words of its kind, a misspelt name included", async () => {
		expect(
			(await suggestEstablishments("Hôpital Lariboisière", 4, "FR")).map((row) => row.slug),
		).toEqual(["hopital-lariboisiere-750100125"]);
		// An establishment's name is never a person's: a near spelling counts without its kind.
		expect((await suggestEstablishments("Lariboisière", 4, "FR")).map((row) => row.slug)).toEqual([
			"hopital-lariboisiere-750100125",
		]);
		expect(await names("Hospital Comarcal de Jarrio", "ES")).toEqual(["Hospital de Jarrio"]);
		expect(await names("Centro de Salud Benasque", "ES")).toEqual(["Cons. Benasque"]);
		expect(await names("Ospedale di Cles", "IT")).toEqual(["Presidio Ospedaliero di Cles"]);
		expect(await names("Agostino Gemelli", "IT")).toEqual([
			"Fondazione Policlinico Universitario A. Gemelli IRCCS",
		]);
	});

	it("still requires the establishment's own words", async () => {
		expect(await names("Hospital Comarcal de Oviedo", "ES")).toEqual([]);
		expect(await suggestEstablishments("Hôpital Necker", 4, "FR")).toEqual([]);
	});

	it("finds an establishment by its FINESS name as well as its own", async () => {
		expect(
			(await suggestEstablishments("Centre hospitalier de Mende", 4, "FR")).map((row) => row.slug),
		).toEqual(["centre-hospitalier-de-mende-480780097", "centre-de-sante-de-mende-480000001"]);
		expect((await suggestEstablishments("CH Lozère", 4, "FR")).map((row) => row.slug)).toEqual([
			"centre-hospitalier-de-mende-480780097",
		]);
	});

	it("ranks the exact name first", async () => {
		expect((await names("Hospital Universitario La Paz", "ES"))[0]).toBe(
			"Hospital Universitario La Paz",
		);
	});

	it("does not let pharmacies crowd the hospital out, unless a pharmacy is asked", async () => {
		const gemelli = await names("Gemelli", "IT");
		expect(gemelli).toHaveLength(6);
		expect(gemelli[0]).toBe("Fondazione Policlinico Universitario A. Gemelli IRCCS");
		expect((await names("San Martino", "IT"))[0]).toBe("Ospedale Policlinico San Martino");
		expect((await names("Farmacia Gemelli", "IT"))[0]).toBe("Farmacia Gemelli 1");
	});

	it("ranks first the kind a name is typed with, in the town it names (#352)", async () => {
		const found = async (name: string, country: string) =>
			(await searchPractitioners({ country, name, page: 1 })).results.map((row) => row.lastName);
		expect((await found("Stryn apotek", "NO"))[0]).toBe("Vitusapotek Stryn");
		expect((await names("Stryn apotek", "NO"))[0]).toBe("Vitusapotek Stryn");
		// The out-of-hours clinics of Oslo first, the one of Nittedal named after Oslo next, then
		// the dental clinic.
		const oslo = await found("Oslo legevakt", "NO");
		expect(oslo.slice(0, 3).sort()).toEqual([
			"Oslo Kommune Helseetaten Legevakten i Oslo",
			"Oslo Universitetssykehus HF Oslo Legevakt",
			"Tannlegevakt Oslo S og Legevakt Oslo S",
		]);
		expect(oslo[3]).toBe("Legevakt med Hjemmebesøk, Online og Dropin Oslo");
		// "UZ" is the hospitals, and the words university hospitals' names spell out.
		const gent = await found("UZ Gent", "BE");
		expect(gent.slice(0, 2)).toEqual(["Universitair Ziekenhuis Gent", "AZ Sint-Lucas Gent"]);
		expect(gent.slice(2).every((name) => name.includes("WZC"))).toBe(true);
		const leuven = await found("UZ Leuven", "BE");
		expect(leuven.slice(0, 2).sort()).toEqual([
			"Universitaire Ziekenhuizen van de K.U.Leuven, Campus Gasthuisberg",
			"Universitaire Ziekenhuizen van de K.U.Leuven, Campus Stadscampus",
		]);
		expect(leuven[2]).toBe("Universitaire Ziekenhuizen van de K.U.Leuven, Campus Pellenberg");
		// A name with no kind keeps its order.
		expect(await found("Stryn", "NO")).toHaveLength(5);
	});

	it("suggests, for a text naming care, only the establishments its words name (#352)", async () => {
		const slugs = async (query: string, strict: boolean) =>
			(await suggestEstablishments(query, 4, "FR", strict)).map((row) => row.slug);
		expect(await slugs("kine", false)).toContain("cmp-enfants-diatkine");
		expect(await slugs("kine", true)).toEqual(["centre-de-kinesitherapie-du-drac"]);
		expect(await slugs("kiné", true)).toEqual(["centre-de-kinesitherapie-du-drac"]);
	});

	it("finds an institution's pages by its proper name", async () => {
		expect(await names("CHUV", "CH")).toEqual(["Centre hospitalier universitaire vaudois"]);
		expect((await names("HUG", "CH")).sort()).toEqual([
			"HUG - Example Unit",
			"Hugo Apotheke",
			"Hôpitaux Universitaires de Genève - Site Belle-Idée",
			"Hôpitaux Universitaires de Genève - Site Cluse-Roseraie",
		]);
		expect((await names("HUG", "CH")).at(-1)).toBe("Hugo Apotheke");
	});

	it("matches the full institutional name to whole-word acronym records", async () => {
		const results = await names("Hôpitaux universitaires de Genève", "CH");
		expect(results).toContain("HUG - Example Unit");
		expect(results).not.toContain("Hugo Apotheke");
	});

	it("ranks the explicitly requested hospital before a closer pharmacy name", async () => {
		const query = "St Example's Hospital";
		expect((await names(query, "IE"))[0]).toBe("Saint Example's Hospital");
		expect(
			(await searchPractitioners({ country: "IE", name: query, page: 1 })).results[0]?.lastName,
		).toBe("Saint Example's Hospital");
	});

	it("keeps people's names strict", async () => {
		expect(await names("kine", "FR")).toEqual([]);
		expect(await names("dent", "FR")).toEqual([]);
		expect(await names("deni", "FR")).toEqual(["Martin"]);
		expect(await names("dupond", "FR")).toEqual(["Dupont"]);
		// A person's name keeps every word typed, kind words included.
		expect(await names("Hôpital Martin", "FR")).toEqual([]);
		expect((await names("Martin", "FR")).sort()).toEqual(["Martin", "Martin"]);
	});

	it("finds an institution by the word of its kind it is known by (#288)", async () => {
		expect((await names("Regionaalhaigla", "EE"))[0]).toBe("Põhja-Eesti Regionaalhaigla");
		expect((await names("PERH", "EE"))[0]).toBe("Põhja-Eesti Regionaalhaigla");
		expect((await names("Kliinikum", "EE"))[0]).toBe("Tartu Ülikooli Kliinikum");
		const found = await searchPractitioners({ country: "PL", name: "Diagnostyka", page: 1 });
		expect(found.results.map((row) => row.lastName)).toEqual(["MEDYCZNE LABORATORIUM DIAGNOSTYKA"]);
	});

	it("does not substitute a pharmacy for an explicitly named Swedish health centre", async () => {
		expect(await names("Exempel vårdcentral", "SE")).toEqual([]);
		expect(await names("Exempel", "SE")).toEqual(["Apoteket Exempel"]);
		expect(await names("Prov vårdcentral", "SE")).toEqual(["Prov vårdcentral"]);
		expect(await names("Prov apotek", "SE")).toEqual(["Apoteket Prov"]);
		const results = async (name: string) =>
			(await searchPractitioners({ country: "SE", name, page: 1 })).results.map(
				(row) => row.lastName,
			);
		expect(await results("Exempel vårdcentral")).toEqual([]);
		expect(await results("Prov vårdcentral")).toEqual(["Prov vårdcentral"]);
		expect(await results("Prov apotek")).toEqual(["Apoteket Prov"]);
	});

	it("lists the doctors of a health centre named as such, never by a person's name (#288)", async () => {
		const sites = async (query: string) => practiceSitesNamed({ query, country: "SI" });
		const [zd] = await sites("Zdravstveni dom Tolmin");
		expect(zd).toBeDefined();
		expect(await sites("ZD Tolmin")).toEqual([zd]);
		// Not a person's name, not another market's, not a place of care with a page of its own.
		expect(await sites("Ana Novak")).toEqual([]);
		expect(await practiceSitesNamed({ query: "ZD Tolmin", country: "HR" })).toEqual([]);
		expect(await practiceSitesNamed({ query: "Hôpital Lariboisière", country: "FR" })).toEqual([]);
		const doctors = await searchPractitioners({ country: "SI", siteIds: [zd as number], page: 1 });
		expect(doctors.results.map((row) => row.lastName)).toEqual(["Kranjc", "Novak"]);
		expect(doctors.results.map((row) => row.siteName)).toEqual([
			"Zdravstveni dom Tolmin",
			"Zdravstveni dom Tolmin",
		]);
	});

	it("looks the initials of a name up among the establishments only (#288)", async () => {
		// "Agostino Gemelli" finds "A. Gemelli" (above), "Denise Martin" finds Denise Martin, a
		// person's name with its first name's initial too; the initials themselves are looked up
		// among the establishments only (search-volumes.integration.test.ts reads the plan).
		expect(
			(await searchPractitioners({ country: "FR", name: "Denise Martin", page: 1 })).results.map(
				(row) => row.firstName,
			),
		).toEqual(["Denise"]);
		expect(await names("Agostino Gemelli", "IT")).toEqual([
			"Fondazione Policlinico Universitario A. Gemelli IRCCS",
		]);
	});

	it("lists the establishments of the place searched, and the practitioners there", async () => {
		const mende = (
			await sql<{ id: number }[]>`
			SELECT id FROM directory.places WHERE country = 'FR' AND code = '48095'
		`
		)[0]?.id as number;
		expect(
			(await findEstablishments({ query: "Mende", country: "FR", placeId: mende, limit: 5 })).map(
				(row) => row.slug,
			),
		).toEqual(["centre-hospitalier-de-mende-480780097", "centre-de-sante-de-mende-480000001"]);
		expect(
			(await findEstablishments({ query: "Lariboisière", country: "FR", placeId: mende, limit: 5 }))
				.length,
		).toBe(0);
		const found = await searchPractitioners({
			country: "FR",
			name: "Durand-Gerbal",
			placeId: mende,
			page: 1,
		});
		expect(found.results.map((row) => row.lastName)).toEqual(["Durand-Gerbal"]);
	});
});
