import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

/*
 * First-load JavaScript budgets of the public pages, gzip, from the server
 * HTML: the module scripts a page loads before it is interactive, minus the
 * framework runtime every page shares (React, React DOM, the Next.js router:
 * `rootMainFiles` of the build manifest, about 130 KB) and the legacy
 * polyfills modern browsers skip (`noModule`). Lighthouse CI (`bun run lhci`)
 * checks the Core Web Vitals; this checks what the pages themselves add.
 *
 * Each budget is about 3 KB above what its type of page weighs: a practitioner 33.2 KB, a French
 * establishment 30.7, the calculator 31.7, a home 29.3 (the international one 22.9), a listing, a
 * directory or an on-duty page 26.9. next-intl's runtime is 12 KB of each. That leaves no room for
 * the route table (4 KB) or a market's taxonomy (9 KB and more): an island of a public page takes
 * the paths the server wrote (`getPathname`), not `~/i18n/navigation`'s `Link`.
 */

const BUDGETS_KB: Record<string, number> = {
	// The map and the booking panel load on demand: neither counts here.
	"/fr/praticien/camille-exemple-19999990013": 36,
	"/fr/praticien/anne-essaiaa-19999991003": 36,
	"/fr/medecin-generaliste/75-paris": 30,
	"/fr/etablissement/centre-hospitalier-fictif-2a9999001": 34,
	// A pharmacy of FINESS+ without any practitioner, and its listing (#323).
	"/fr/etablissement/pharmacie-chrysalide-des-gobelins-759999101": 34,
	"/fr/pharmacie/75-paris/paris-13e-arrondissement": 30,
	"/fr/annuaire/75-paris": 30,
	// The search form's combo boxes and API client load on first interaction.
	"/fr": 32,
	// The locum fee split calculator: its form on the server-drawn controls, no Astryx runtime.
	"/fr/remplacement/calcul-retrocession": 35,
	// A town's list for other sites: its form loads once the page is displayed.
	"/fr/sur-votre-site": 30,
	// The replacement contract generator: the same controls and the calendar that lists its days; its
	// proof of work loads once it is used.
	"/fr/remplacement/contrat": 41,
	// The practices to take over: server-rendered for each request, no island of its own.
	"/fr/remplacement/cabinets-a-reprendre": 30,
	// The open data files: the same, server-rendered without an island.
	"/fr/donnees-ouvertes": 30,
	// The international home: one small island (the language suggestion).
	"/": 26,
	// Switzerland (synthetic fixtures): a facility, a canton's listing, the French home.
	"/ch/einrichtung/universitaetsspital-muster-basel-h225608997": 36,
	"/ch-fr/pharmacies/geneve": 30,
	"/ch-fr": 32,
	// Ireland (synthetic fixtures): its home and a county's listing; Irish labels stay out of
	// the other markets' islands and theirs out of Ireland's.
	"/ie": 32,
	"/ie/pharmacy/cork": 30,
	// Lithuania (synthetic fixtures): an institution, a municipality's listing, the home.
	"/lt/istaiga/uab-pavyzdine-klinika-9000-90000001": 36,
	"/lt/medicinos-centrai/vilniaus-miesto-savivaldybe": 30,
	"/lt": 32,
	// Slovenia (synthetic fixtures): a doctor, a municipality's listing, the home.
	"/si/zdravnik/ana-primer-si90001": 36,
	"/si/druzinski-zdravnik/osrednjeslovenska/ljubljana": 30,
	"/si": 32,
	// Croatia (synthetic fixtures): a doctor, a town's listing, the home.
	"/hr/lijecnik/ana-primjer-hr5550001": 36,
	"/hr/obiteljska-medicina/bjelovarsko-bilogorska/bjelovar": 30,
	"/hr": 32,
	// Latvia (synthetic fixtures): a pharmacy (its phone, its map), a parish's listing, the home.
	"/lv/iestade/paraugu-aptieka-1-a900001": 36,
	"/lv/aptiekas/siguldas-novads/mores-pagasts": 30,
	"/lv": 32,
	// Sweden (synthetic fixtures): its home and a municipality's listing.
	"/se": 32,
	"/se/apoteken/stockholms-lan/stockholm": 30,
	// Malta (synthetic fixtures): a pharmacy, a district's listing, the home.
	"/mt/facility/example-valletta-pharmacy-dl901": 36,
	"/mt/community-pharmacies/southern-harbour": 30,
	"/mt": 32,
	// The Netherlands (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/nl/zorglocatie/voorbeeldapotheek-centrum-a990000000001": 36,
	"/nl/apotheek/noord-holland/amsterdam": 30,
	"/nl": 32,
	// Denmark (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001": 36,
	"/dk/apoteker/oestdanmark/koebenhavn": 30,
	"/dk": 32,

	// Slovakia (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/sk/zariadenie/lekaren-priklad-bl99001": 36,
	"/sk/lekarne/banska-bystrica/banska-bystrica": 30,
	"/sk": 32,
	// Cyprus's pharmacies on duty (synthetic rota): server-rendered for each request, no island
	// of their own.
	"/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos": 30,
	// The guide pages of on-duty pharmacies (no rota read there): a commune's, a department's, a
	// market's hub without place pages.
	"/fr/pharmacie-de-garde/69-rhone/lyon": 30,
	"/de/apotheken-notdienst/landkreis-havelland": 30,
	"/at/apotheken-notdienst": 30,
	// Iceland (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12": 36,
	"/is/lyfjabudir/hofudborgarsvaedid/reykjavik": 30,
	"/is": 32,
};

const manifest = JSON.parse(
	readFileSync(fileURLToPath(new URL("../.next/build-manifest.json", import.meta.url)), "utf8"),
) as { rootMainFiles: string[]; polyfillFiles: string[] };
const shared = new Set([...manifest.rootMainFiles, ...manifest.polyfillFiles]);

for (const [path, budget] of Object.entries(BUDGETS_KB)) {
	test(`${path} adds at most ${budget} KB of JavaScript (gzip) to the framework`, async ({
		request,
	}) => {
		const response = await request.get(path);
		// The small page of a 404 would pass any budget.
		expect(response.status()).toBe(200);
		const html = await response.text();
		const scripts = new Set(
			[...html.matchAll(/<script\b[^>]*\bsrc="\/_next\/([^"]+)"[^>]*>/g)]
				.filter((match) => !/\bnoModule\b/i.test(match[0]))
				.map((match) => match[1] ?? ""),
		);
		let bytes = 0;
		const sizes: string[] = [];
		for (const file of scripts) {
			if (shared.has(file)) continue;
			const body = await (await request.get(`/_next/${file}`)).body();
			const gzip = gzipSync(body).length;
			bytes += gzip;
			sizes.push(`${file} ${(gzip / 1024).toFixed(1)} KB`);
		}
		expect(bytes / 1024, sizes.join("\n")).toBeLessThanOrEqual(budget);
	});
}

/*
 * HTML budgets of the pages with the most places of care, raw and gzip: a page shows its first
 * places in full and sums up the others by region (`PLACES_SHOWN`), so a laboratory network of 901
 * places weighs about as much as a hospital (153 KB raw, 24 KB gzip, against 116 and 21 KB). Every
 * place in full made ALAB's page 3.1 MB of HTML, 7 to 10 s to load (#283).
 */
const PLACE_PAGE_BUDGETS_KB: Record<string, { raw: number; gzip: number }> = {
	"/pl/placowka/laboratorium-siec-przyklad-900020": { raw: 200, gzip: 40 },
};

for (const [path, budget] of Object.entries(PLACE_PAGE_BUDGETS_KB)) {
	test(`${path} weighs at most ${budget.raw} KB of HTML (${budget.gzip} KB gzip)`, async ({
		request,
	}) => {
		const response = await request.get(path);
		expect(response.status()).toBe(200);
		const html = await response.body();
		expect(html.length / 1024).toBeLessThanOrEqual(budget.raw);
		expect(gzipSync(html).length / 1024).toBeLessThanOrEqual(budget.gzip);
	});
}

/*
 * HTML budgets of the practitioner space's sign-in and sign-up pages, gzip: their forms get only
 * the messages they read (`PRO_MESSAGES`), not the whole catalogue with every market's privacy
 * policy and terms (334 KB gzip before #240; a public page weighs 23 to 55 KB).
 */
const HTML_BUDGETS_KB: Record<string, number> = {
	"/fr/pro/connexion": 80,
	"/fr/pro/inscription": 80,
	"/gb/pro/connexion": 80,
	"/ie/pro/inscription": 80,
};

const privacyLead = (locale: string) =>
	(
		JSON.parse(
			readFileSync(fileURLToPath(new URL(`../messages/${locale}.json`, import.meta.url)), "utf8"),
		) as { PrivacyPage: { lead: string } }
	).PrivacyPage.lead;
const PRIVACY_LEADS = [privacyLead("fr"), privacyLead("en")];

for (const [path, budget] of Object.entries(HTML_BUDGETS_KB)) {
	test(`${path} weighs at most ${budget} KB of HTML (gzip), without the privacy policy`, async ({
		request,
	}) => {
		const response = await request.get(path);
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(gzipSync(html).length / 1024).toBeLessThanOrEqual(budget);
		for (const lead of PRIVACY_LEADS) expect(html).not.toContain(lead);
		// The legal pages' namespaces (`PrivacyPage`, `PrivacyIe`, `TermsGb`, `DataCh`...).
		expect(html).not.toMatch(/\b(?:Privacy|Terms|Data)(?:Page|[A-Z][a-z])\b/);
	});
}
