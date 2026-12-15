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
 */

const BUDGETS_KB: Record<string, number> = {
	// The map and the booking panel load on demand: neither counts here. About 60.3 KB since
	// next-intl 4.16 (query strings in hrefs, +0.2 KB) and the transitive updates (+0.1 KB).
	"/fr/praticien/camille-exemple-19999990013": 61,
	"/fr/praticien/anne-essaiaa-19999991003": 61,
	"/fr/medecin-generaliste/75-paris": 60,
	"/fr/etablissement/centre-hospitalier-fictif-2a9999001": 60,
	// A pharmacy of FINESS+ without any practitioner, and its listing (#323).
	"/fr/etablissement/pharmacie-chrysalide-des-gobelins-759999101": 60,
	"/fr/pharmacie/75-paris/paris-13e-arrondissement": 60,
	"/fr/annuaire/75-paris": 60,
	// The search form's combo boxes and API client load on first interaction.
	"/fr": 60,
	// The locum fee split calculator: its form on the server-drawn controls, no Astryx runtime.
	"/fr/remplacement/calcul-retrocession": 60,
	// The international home: one small island (the language suggestion).
	"/": 60,
	// Switzerland (synthetic fixtures): a facility, a canton's listing, the French home.
	"/ch/einrichtung/universitaetsspital-muster-basel-h225608997": 61,
	"/ch-fr/pharmacies/geneve": 60,
	"/ch-fr": 60,
	// Ireland (synthetic fixtures): its home and a county's listing; Irish labels stay out of
	// the other markets' islands and theirs out of Ireland's.
	"/ie": 60,
	"/ie/pharmacy/cork": 60,
	// Lithuania (synthetic fixtures): an institution, a municipality's listing, the home.
	"/lt/istaiga/uab-pavyzdine-klinika-9000-90000001": 61,
	"/lt/medicinos-centrai/vilniaus-miesto-savivaldybe": 60,
	"/lt": 60,
	// Slovenia (synthetic fixtures): a doctor, a municipality's listing, the home.
	"/si/zdravnik/ana-primer-si90001": 61,
	"/si/druzinski-zdravnik/osrednjeslovenska/ljubljana": 60,
	"/si": 60,
	// Croatia (synthetic fixtures): a doctor, a town's listing, the home.
	"/hr/lijecnik/ana-primjer-hr5550001": 61,
	"/hr/obiteljska-medicina/bjelovarsko-bilogorska/bjelovar": 60,
	"/hr": 60,
	// Latvia (synthetic fixtures): a pharmacy (its phone, its map), a parish's listing, the home.
	// About 35.1, 30.6 and 31.9 KB, as Switzerland's.
	"/lv/iestade/paraugu-aptieka-1-a900001": 61,
	"/lv/aptiekas/siguldas-novads/mores-pagasts": 60,
	"/lv": 60,
	// Sweden (synthetic fixtures): its home and a municipality's listing.
	"/se": 60,
	"/se/apoteken/stockholms-lan/stockholm": 60,
	// Malta (synthetic fixtures): a pharmacy, a district's listing, the home.
	"/mt/facility/example-valletta-pharmacy-dl901": 61,
	"/mt/community-pharmacies/southern-harbour": 60,
	"/mt": 60,
	// The Netherlands (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/nl/zorglocatie/voorbeeldapotheek-centrum-a990000000001": 61,
	"/nl/apotheek/noord-holland/amsterdam": 60,
	"/nl": 60,
	// Denmark (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001": 61,
	"/dk/apoteker/oestdanmark/koebenhavn": 60,
	"/dk": 60,

	// Slovakia (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/sk/zariadenie/lekaren-priklad-bl99001": 61,
	"/sk/lekarne/banska-bystrica/banska-bystrica": 60,
	"/sk": 60,
	// Cyprus's pharmacies on duty (synthetic rota): server-rendered for each request, no island
	// of their own.
	"/cy/diimerevonta-farmakeia/eparchia-lefkosias/strovolos": 60,
	// The guide pages of on-duty pharmacies (no rota read there): a commune's, a department's, a
	// market's hub without place pages.
	"/fr/pharmacie-de-garde/69-rhone/lyon": 60,
	"/de/apotheken-notdienst/landkreis-havelland": 60,
	"/at/apotheken-notdienst": 60,
	// Iceland (synthetic fixtures): a pharmacy, a municipality's listing, the home.
	"/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12": 61,
	"/is/lyfjabudir/hofudborgarsvaedid/reykjavik": 60,
	"/is": 60,
};

const manifest = JSON.parse(
	readFileSync(fileURLToPath(new URL("../.next/build-manifest.json", import.meta.url)), "utf8"),
) as { rootMainFiles: string[]; polyfillFiles: string[] };
const shared = new Set([...manifest.rootMainFiles, ...manifest.polyfillFiles]);

for (const [path, budget] of Object.entries(BUDGETS_KB)) {
	test(`${path} adds at most ${budget} KB of JavaScript (gzip) to the framework`, async ({
		request,
	}) => {
		const html = await (await request.get(path)).text();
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
