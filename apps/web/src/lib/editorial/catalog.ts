import { z } from "zod";
import { isIndexableLocale, LOCALE_PREFIXES, LOCALES, type Locale, marketOf } from "~/i18n/locales";
import { registeredArticles } from "./registered";

// An exact official host must be reviewed before adding an article from a new publisher.
export const OFFICIAL_HOSTS: Readonly<Partial<Record<Locale, readonly string[]>>> = {
	fr: ["www.assurance-maladie.ameli.fr", "www.ameli.fr", "acceslibre.beta.gouv.fr"],
	"en-GB": ["www.nhs.uk", "digital.nhs.uk", "www.england.nhs.uk"],
	"en-MT": ["primaryhealthcare.gov.mt"],
	"is-IS": ["island.is"],
	"de-DE": ["www.bundesgesundheitsministerium.de"],
	"de-AT": [
		"www.data.gv.at",
		"www.ris.bka.gv.at",
		"www.gesundheit.gv.at",
		"www.sozialministerium.gv.at",
	],
	"cs-CZ": ["www.nzip.cz"],
	"es-ES": ["www.sanidad.gob.es", "www.boe.es"],
	"it-IT": ["www.dati.salute.gov.it", "www.dati.gov.it", "www.salute.gov.it"],
	"de-CH": ["opendata.swiss", "www.fedlex.admin.ch", "www.bag.admin.ch"],
	"fr-CH": ["opendata.swiss", "www.fedlex.admin.ch", "www.bag.admin.ch"],
	"it-CH": ["opendata.swiss", "www.fedlex.admin.ch", "www.bag.admin.ch"],
	"et-EE": ["andmed.eesti.ee", "www.riigiteataja.ee", "www.terviseportaal.ee", "tervisekassa.ee"],
	"pl-PL": ["dane.gov.pl", "isap.sejm.gov.pl", "pacjent.gov.pl", "www.nfz.gov.pl"],
	"nb-NO": ["data.norge.no", "lovdata.no", "www.helsenorge.no"],
	"en-IE": ["www.hiqa.ie", "www.psi.ie", "www.hse.ie", "about.hse.ie", "www2.hse.ie"],
	"fi-FI": ["avoindata.suomi.fi", "www.finlex.fi", "www.kela.fi"],
	"lt-LT": ["data.gov.lt", "vdai.lrv.lt", "ligoniukasa.lrv.lt"],
	"sl-SI": ["api.zzzs.si", "podatki.gov.si", "zavarovanec.zzzs.si"],
	"el-CY": ["www.data.gov.cy", "www.gesy.org.cy"],
	"lv-LV": ["data.gov.lv", "likumi.lv", "www.vmnvd.gov.lv"],
	"sv-SE": ["www.lakemedelsverket.se", "www.riksdagen.se", "www.1177.se"],
	"hr-HR": ["hzzo.hr", "data.gov.hr"],
	"nl-NL": ["www.igj.nl", "www.vzinfo.nl", "www.rijksoverheid.nl"],
	"nl-BE": ["www.inami.fgov.be", "www.vlaanderen.be", "www.riziv.fgov.be"],
	"fr-BE": ["www.inami.fgov.be"],
	"da-DK": ["laegemiddelstyrelsen.dk", "www.sundhed.dk"],
	"sk-SK": ["opendata.bbsk.sk", "health.gov.sk", "www.health.gov.sk"],
};
const date = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.refine((value) => {
		const parsed = new Date(value);
		return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
	});
const source = z.strictObject({
	title: z.string().min(3),
	publisher: z.string().min(2),
	url: z.url({ protocol: /^https$/ }),
	checkedAt: date,
});
export const editorialSchema = z
	.strictObject({
		locale: z.enum(LOCALES),
		kind: z.enum(["news", "guide"]),
		slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
		title: z.string().min(10).max(90),
		description: z.string().min(50).max(155),
		publishedAt: date,
		updatedAt: date,
		eventDate: date.optional(),
		sources: z.array(source).min(1),
		sections: z
			.array(
				z.strictObject({
					heading: z.string().min(3).max(120),
					paragraphs: z.array(z.string().min(20)).min(1),
					/** Zero-based indexes into sources; every section identifies its evidence. */
					evidence: z.array(z.number().int().nonnegative()).min(1),
				}),
			)
			.min(2),
	})
	.superRefine((article, ctx) => {
		if (
			!isIndexableLocale(article.locale) ||
			article.updatedAt < article.publishedAt ||
			(article.kind === "news" &&
				(!article.eventDate ||
					article.eventDate > article.publishedAt ||
					Date.parse(article.publishedAt) - Date.parse(article.eventDate) > 7 * 86400_000)) ||
			(article.kind === "guide" && article.eventDate)
		) {
			ctx.addIssue({ code: "custom", message: "Invalid article locale, dates or kind" });
		}
		for (const published of article.sources) {
			if (
				!(OFFICIAL_HOSTS[article.locale] ?? []).includes(new URL(published.url).hostname) ||
				published.checkedAt < article.updatedAt
			) {
				ctx.addIssue({ code: "custom", message: "Source host or check date not verified" });
			}
		}
		for (const section of article.sections) {
			if (section.evidence.some((index) => index >= article.sources.length)) {
				ctx.addIssue({ code: "custom", message: "Section cites a missing source" });
			}
		}
	});
export type EditorialArticle = z.infer<typeof editorialSchema>;

// Explicit imports bundle reviewed content at build time, never scheduled drafts.
export const EDITORIAL_ARTICLES: readonly EditorialArticle[] = registeredArticles
	.map((item) => editorialSchema.parse(item))
	.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug));

/** France's interface translations can read the French originals, but other markets' articles
 * are never silently translated or presented as evidence about another country. */
const editorialLocale = (locale: Locale): Locale => (marketOf(locale) === "FR" ? "fr" : locale);
export function editorialFor(locale: Locale): EditorialArticle[] {
	return EDITORIAL_ARTICLES.filter((item) => item.locale === editorialLocale(locale));
}
export function editorialBySlug(locale: Locale, slug: string): EditorialArticle | undefined {
	return editorialFor(locale).find((item) => item.slug === slug);
}
export function editorialPaths(segment: string): { path: string; lastmod: string }[] {
	const items = EDITORIAL_ARTICLES.filter((item) => LOCALE_PREFIXES[item.locale] === `/${segment}`);
	const newest = items
		.map((item) => item.updatedAt)
		.sort()
		.at(-1);
	return [
		...(newest ? [{ path: "/guides", lastmod: newest }] : []),
		...items.map((item) => ({ path: `/guides/${item.slug}`, lastmod: item.updatedAt })),
	];
}
