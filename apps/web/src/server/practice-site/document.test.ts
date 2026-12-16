import { PRACTICE_SITE_SECTIONS } from "@apercura/core/practice-site";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { type SiteDocumentOptions, siteHomePage, siteLegalPage } from "./document";
import { siteStylesheet } from "./stylesheet";
import type { PracticeSiteView } from "./view";

vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: "fr"; namespace: "PracticeSite" }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace }),
}));

const VIEW: PracticeSiteView = {
	name: "Dr Camille Exemple",
	occupation: "Médecin généraliste",
	town: "Exempleville",
	photoKey: "photos/example.webp",
	bookingUrl: "https://apercura.example/fr/praticien/camille-exemple?rdv=1",
	phone: { e164: "+33100000000", display: "01 00 00 00 00" },
	welcome: "Bienvenue.\n\nÀ bientôt.",
	absences: [{ text: "Absence du 2 au 20 août 2027", note: "Remplacement assuré." }],
	emergency: "En cas d’urgence vitale, appelez le 15 ou 112.",
	order: [...PRACTICE_SITE_SECTIONS],
	content: {
		presentation: { bio: "Médecine générale." },
		practitioners: { headline: "Au cabinet depuis 2010", registerNumber: "00000000000" },
		hours: [
			{
				place: "Cabinet",
				days: [{ day: "Lundi", ranges: ["09:00–12:00", "14:00–18:00"] }],
				notes: ["Sur rendez-vous uniquement"],
			},
		],
		fees: {
			facts: [{ label: "Consultation", value: "30 €" }],
			note: null,
			source: "Source.",
			notice: "Notice.",
		},
		languages: "Français, Anglais",
		access: {
			places: [
				{
					name: "Cabinet",
					addressLines: ["1 rue de l’Exemple", "99999 Exempleville"],
					phone: { e164: "+33100000000", display: "01 00 00 00 00" },
				},
			],
			facts: ["Accès de plain-pied"],
			notes: null,
		},
		practical: [{ label: "Moyens de paiement", value: "Espèces" }],
	},
	legal: {
		name: "Camille Exemple",
		address: "1 rue de l’Exemple\n99999 Exempleville",
		siret: "00000000100008",
	},
	structuredData: (url) => ({ "@context": "https://schema.org", "@graph": [{ url }] }),
};

const SERVED: SiteDocumentOptions = {
	view: VIEW,
	links: {
		home: "/site/cabinet-exemple",
		legal: "/site/cabinet-exemple/mentions-legales",
		stylesheet: "/site/cabinet-exemple/style.css?v=1",
		photo: "/site/cabinet-exemple/photo.webp?v=1",
	},
	host: { name: "Hébergeur Exemple", address: "2 rue de l’Exemple", phone: "01 00 00 00 01" },
	canonical: null,
	url: "https://apercura.example/site/cabinet-exemple",
};
const EXPORTED: SiteDocumentOptions = {
	view: VIEW,
	links: {
		home: "index.html",
		legal: "mentions-legales.html",
		stylesheet: "style.css",
		photo: "photo.webp",
	},
	host: null,
	canonical: null,
	url: null,
	exported: true,
};

describe("the pages of a practice site", () => {
	beforeEach(() => vi.stubEnv("APP_URL", "https://apercura.example"));

	it("prints the sections in the owner's order, and no other", async () => {
		const page = await siteHomePage({
			...SERVED,
			view: { ...VIEW, order: ["hours", "presentation"] },
		});
		expect([...page.matchAll(/<h2 id="(\w+)"/g)].map((match) => match[1])).toEqual([
			"hours",
			"presentation",
		]);
		expect(page).not.toContain("Consultation");
	});

	it("says first when the practitioner is away, then whom to call", async () => {
		const page = await siteHomePage(SERVED);
		expect(page.indexOf("Absence du 2")).toBeLessThan(page.indexOf("Bienvenue."));
		expect(page.match(/appelez le 15/g)).toHaveLength(1);
		expect(await siteHomePage({ ...SERVED, view: { ...VIEW, absences: [] } })).toContain(
			"appelez le 15",
		);
	});

	it("stays out of search engines on the app's host, and names itself on its own", async () => {
		for (const render of [siteHomePage, siteLegalPage]) {
			const served = await render(SERVED);
			expect(served).toContain('<meta name="robots" content="noindex">');
			expect(served).not.toContain("canonical");
		}
		const own = { ...SERVED, canonical: "https://cabinet-exemple.sites.example.org/" };
		expect(await siteHomePage(own)).toContain(
			'<link rel="canonical" href="https://cabinet-exemple.sites.example.org/">',
		);
		const legal = await siteLegalPage(own);
		expect(legal).toContain(
			'<link rel="canonical" href="https://cabinet-exemple.sites.example.org/mentions-legales">',
		);
		expect(legal).not.toContain("noindex");
	});

	it("names the publisher and the host", async () => {
		const page = await siteLegalPage(SERVED);
		for (const fact of ["Camille Exemple", "000 000 001 00008", "Hébergeur Exemple"]) {
			expect(page).toContain(fact);
		}
		expect(await siteLegalPage(EXPORTED)).toContain("À compléter");
	});

	it("keeps an owner's text a text", async () => {
		const hostile = `</script><img src=x onerror="alert(1)">`;
		const view: PracticeSiteView = {
			...VIEW,
			name: hostile,
			welcome: hostile,
			legal: { ...VIEW.legal, name: hostile },
			structuredData: () => ({ name: hostile }),
		};
		for (const page of [
			await siteHomePage({ ...SERVED, view }),
			await siteLegalPage({ ...SERVED, view }),
		]) {
			expect(page).not.toContain("<img src=x");
			expect(page.match(/<\/script>/g) ?? []).toHaveLength(page.includes("ld+json") ? 1 : 0);
		}
	});

	it("exports no script, and no address but Apercura's own", async () => {
		const pages = [
			await siteHomePage(EXPORTED),
			await siteLegalPage(EXPORTED),
			siteStylesheet("lagoon", (file) => file),
		];
		for (const page of pages) {
			expect(page).not.toMatch(/<script|<iframe|<object|<form|javascript:|\son\w+=/i);
			const urls = [...page.matchAll(/(?:https?:)?\/\/[^\s"')]+/g)].map((match) => match[0]);
			expect(urls.filter((url) => new URL(url).origin !== "https://apercura.example")).toEqual([]);
			// What the browser loads by itself, as opposed to a link somebody follows.
			const loaded = [
				...page.matchAll(/(?:src|<link rel="stylesheet" href)="([^"]+)"|url\("([^"]+)"\)/g),
			].map((match) => match[1] ?? match[2]);
			expect(loaded.filter((file) => !/^[a-z-]+\.(?:css|webp|woff2)$/.test(file ?? ""))).toEqual(
				[],
			);
		}
	});
});
