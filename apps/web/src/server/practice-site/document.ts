import "server-only";
import type { PracticeSiteSectionKind } from "@apercura/core/practice-site";
import { getTranslations } from "next-intl/server";
import { serializeJsonLd } from "~/components/json-ld";
import { CONTENT_LANGUAGES } from "~/lib/seo";
import { siteOrigin } from "~/lib/site-url";
import { PRACTICE_SITE_LOCALE } from "./config";
import { type Html, html, paragraphs, trustedHtml } from "./html";
import type { Phone, PracticeSiteView, SiteAnnouncement } from "./view";

/**
 * Where a site's own files are, as its pages link them: under `/site/{slug}`, at the root of its
 * host, in the preview, or beside each other in the export.
 */
export interface SiteLinks {
	home: string;
	legal: string;
	stylesheet: string;
	photo: string;
}

/** Who hosts the site: the instance, or, in the export, a line its owner has to fill in. */
export type SiteHost = { name: string; address: string; phone: string } | null;

export interface SiteDocumentOptions {
	view: PracticeSiteView;
	links: SiteLinks;
	host: SiteHost;
	/** The site's address on its own host, the only one the instance lets search engines keep. */
	canonical: string | null;
	/** Exported: its owner decides who finds it, so nothing is asked of search engines. */
	exported?: boolean;
	/** Structured data at this address; null in the export, whose address nobody knows yet. */
	url: string | null;
	/** The owner's own preview says so at the top. */
	preview?: boolean;
}

const texts = () => getTranslations({ locale: PRACTICE_SITE_LOCALE, namespace: "PracticeSite" });
type Texts = Awaited<ReturnType<typeof texts>>;

const telephone = (phone: Phone) => `tel:${phone.e164}`;

/** One whole page: the head, the header every page shares in its own words, and the footer. */
function siteDocument(
	t: Texts,
	{ view, links, canonical, exported = false, preview = false }: SiteDocumentOptions,
	page: {
		title: string;
		description?: string;
		path: string;
		header: Html;
		main: Html;
		data?: object;
	},
): string {
	return html`<!doctype html>
<html lang="${CONTENT_LANGUAGES[PRACTICE_SITE_LOCALE]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title}</title>
${page.description ? html`<meta name="description" content="${page.description}">\n` : null}${
	canonical
		? html`<link rel="canonical" href="${new URL(page.path, canonical).href}">\n`
		: exported
			? null
			: html`<meta name="robots" content="noindex">\n`
}<link rel="stylesheet" href="${links.stylesheet}">
${page.data ? html`<script type="application/ld+json">${trustedHtml(serializeJsonLd(page.data))}</script>\n` : null}</head>
<body>
<a class="skip" href="#content">${t("skip")}</a>
${preview ? html`<div class="preview"><p class="column">${t("preview")}</p></div>\n` : null}<header class="band"><div class="column">
${page.header}
</div></header>
<main id="content" class="column" tabindex="-1">
${page.main}
</main>
<footer><div class="column">
<p>${view.name}, ${view.occupation}</p>
<p>${t("privacy")}</p>
<ul>
<li><a href="${links.legal}">${t("legalLink")}</a></li>
<li><a href="${siteOrigin()}">${t("madeWith")}</a></li>
</ul>
</div></footer>
</body>
</html>
`.toString();
}

const facts = (rows: readonly { label: string; value: string | readonly string[] }[]) =>
	html`<dl class="facts">${rows.map(
		({ label, value }) =>
			html`<div><dt>${label}</dt>${[value].flat().map((line) => html`<dd>${line}</dd>`)}</div>`,
	)}</dl>`;

/**
 * An announcement's body: its paragraphs, line breaks, bold text and links, every string escaped.
 * Links to other sites say so to search engines (`ugc nofollow`) and send no referrer.
 */
const announcementBody = (body: SiteAnnouncement["body"]) =>
	body.map(
		(paragraph) =>
			html`<p class="text">${paragraph.map(
				(line, index) =>
					html`${index > 0 ? html`<br>` : null}${line.map((piece) =>
						piece.type === "strong"
							? html`<strong>${piece.text}</strong>`
							: piece.type === "link"
								? html`<a href="${piece.href}" rel="ugc nofollow noopener noreferrer">${piece.text}</a>`
								: piece.text,
					)}`,
			)}</p>`,
	);

/** The urgent announcements, first of all, and the others in a section of their own. */
function announcementBlocks(view: PracticeSiteView): { banner: Html | null; section: Html | null } {
	const block = view.announcements;
	if (!block) return { banner: null, section: null };
	const report = html`<a href="${block.report.href}">${block.report.text}</a>`;
	return {
		banner:
			block.urgent.length > 0
				? html`<div class="notice"><ul>${block.urgent.map(
						({ title, dates, body }) =>
							html`<li><strong>${title}</strong>${dates ? html`<p>${dates}</p>` : null}${announcementBody(body)}</li>`,
					)}</ul><p class="quiet">${report}</p></div>
`
				: null,
		section:
			block.others.length > 0
				? html`<section class="section" aria-labelledby="announcements"><h2 id="announcements">${block.heading}</h2>
<div class="stack">${block.others.map(
						({ title, dates, body }) =>
							html`<div><h3>${title}</h3>${dates ? html`<p class="quiet">${dates}</p>` : null}${announcementBody(body)}</div>`,
					)}<p class="quiet">${block.byOwner} ${report}</p></div></section>
`
				: null,
	};
}

/** What each section prints, under its heading. Only asked for those the view keeps. */
const SECTIONS: Record<
	PracticeSiteSectionKind,
	(t: Texts, view: PracticeSiteView, links: SiteLinks) => Html
> = {
	presentation: (_t, { content }) =>
		html`<div>${paragraphs(content.presentation?.bio ?? "")}</div>`,
	practitioners: (t, view, links) =>
		html`<div class="person">${
			view.photoKey
				? html`<img src="${links.photo}" alt="${t("photoAlt", { name: view.name })}" width="144" height="144">`
				: null
		}<div class="stack"><div><h3>${view.name}</h3><p>${view.occupation}</p>${
			view.content.practitioners.headline
				? html`<p class="quiet">${view.content.practitioners.headline}</p>`
				: null
		}</div>${facts([{ label: t("register"), value: view.content.practitioners.registerNumber }])}</div></div>`,
	hours: (t, { content }) =>
		html`<div class="stack">${(content.hours ?? []).map(
			(place) =>
				html`<div><h3>${place.place}</h3>${
					place.days.length > 0
						? html`<table><caption class="hidden">${t("hoursCaption", { place: place.place })}</caption><tbody>${place.days.map(
								({ day, ranges }) =>
									html`<tr><th scope="row">${day}</th><td>${ranges.map((range) => html`<span>${range}</span>`)}</td></tr>`,
							)}</tbody></table>`
						: null
				}${place.notes.map((note) => html`<p>${note}</p>`)}${
					place.upcoming
						? html`<h4>${place.upcoming.heading}</h4><table><caption class="hidden">${place.upcoming.heading}, ${place.place}</caption><tbody>${place.upcoming.days.map(
								({ date, label, spoken, lines }) =>
									html`<tr><th scope="row"><time datetime="${date}"><span aria-hidden="true">${label}</span><span class="hidden">${spoken}</span></time></th><td>${lines.map(
										(line) =>
											line.spoken
												? html`<span><span aria-hidden="true">${line.text}</span><span class="hidden">${line.spoken}</span></span>`
												: html`<span>${line.text}</span>`,
									)}</td></tr>`,
							)}</tbody></table>`
						: null
				}</div>`,
		)}</div>`,
	fees: (_t, { content }) =>
		content.fees
			? html`<div class="stack">${facts(content.fees.facts)}${
					content.fees.note ? html`<p class="text">${content.fees.note}</p>` : null
				}<p class="text quiet">${content.fees.source} ${content.fees.notice}</p></div>`
			: html``,
	languages: (_t, { content }) => html`<p>${content.languages}</p>`,
	access: (_t, { content }) =>
		html`<div class="stack">${(content.access?.places ?? []).map(
			(place) =>
				html`<div><h3>${place.name}</h3><address>${place.addressLines.map(
					(line) => html`<p>${line}</p>`,
				)}${
					place.phone
						? html`<p class="phone"><a href="${telephone(place.phone)}">${place.phone.display}</a></p>`
						: null
				}</address></div>`,
		)}${
			content.access && (content.access.facts.length > 0 || content.access.notes)
				? html`<div>${content.access.facts.map((fact) => html`<p>${fact}</p>`)}${
						content.access.notes ? html`<p>${content.access.notes}</p>` : null
					}</div>`
				: null
		}</div>`,
	practical: (_t, { content }) => facts(content.practical),
};

/** The home page: the only one a site has besides its legal notice. */
export async function siteHomePage(options: SiteDocumentOptions): Promise<string> {
	const t = await texts();
	const { view, links } = options;
	const announcements = announcementBlocks(view);
	return siteDocument(t, options, {
		title: `${view.name}, ${view.occupation}`,
		description: t("description", {
			subject: [view.name, view.occupation, view.town].filter(Boolean).join(", "),
		}),
		path: "",
		data: options.url ? view.structuredData(options.url) : undefined,
		header: html`<h1>${view.name}</h1>
<p class="occupation">${view.occupation}</p>
${view.town ? html`<p class="town">${view.town}</p>\n` : null}${
	view.bookingUrl || view.phone
		? html`<div class="actions">${
				view.bookingUrl
					? html`<a class="button button-main" href="${view.bookingUrl}">${t("book")}</a>`
					: null
			}${
				view.phone
					? html`<a class="button ${view.bookingUrl ? "button-second" : "button-main"}" href="${telephone(view.phone)}">${t("call", { phone: view.phone.display })}</a>`
					: null
			}</div>`
		: null
}`,
		main: html`${announcements.banner}${
			view.absences.length > 0
				? html`<div class="notice"><ul>${view.absences.map(
						({ text, note }) => html`<li><strong>${text}</strong>${note}</li>`,
					)}</ul><p>${view.emergency}</p></div>\n`
				: null
		}${view.welcome ? html`<div class="welcome">${paragraphs(view.welcome)}</div>\n` : null}${announcements.section}${view.order.map(
			(
				kind,
			) => html`<section class="section" aria-labelledby="${kind}"><h2 id="${kind}">${t(`sections.${kind}`)}</h2>
${SECTIONS[kind](t, view, links)}</section>\n`,
		)}${view.absences.length === 0 ? html`<p class="quiet">${view.emergency}</p>` : null}`,
	});
}

/** The legal notice: the publisher as they stated it, the host, the sources, the visitor's privacy. */
export async function siteLegalPage(options: SiteDocumentOptions): Promise<string> {
	const t = await texts();
	const { view, links, host } = options;
	const { legal } = view;
	const section = (id: string, heading: string, content: Html) =>
		html`<section class="section" aria-labelledby="${id}"><h2 id="${id}">${heading}</h2>
${content}</section>\n`;
	return siteDocument(t, options, {
		title: `${t("legal.title")} · ${view.name}`,
		path: "mentions-legales",
		header: html`<h1>${t("legal.title")}</h1>
<p class="occupation">${view.name}, ${view.occupation}</p>`,
		main: html`${section(
			"publisher",
			t("legal.publisher"),
			facts([
				{ label: t("legal.name"), value: legal.name ?? "" },
				{ label: t("legal.address"), value: (legal.address ?? "").split("\n") },
				...(legal.siret
					? [
							{
								label: t("legal.siret"),
								value: legal.siret.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, "$1 $2 $3 $4"),
							},
						]
					: []),
				{ label: t("legal.director"), value: legal.name ?? "" },
				{ label: t("legal.profession"), value: view.occupation },
				{ label: t("register"), value: view.content.practitioners.registerNumber },
				...(view.phone ? [{ label: t("legal.phone"), value: view.phone.display }] : []),
			]),
		)}${section(
			"host",
			t("legal.host"),
			host
				? facts([
						{ label: t("legal.name"), value: host.name },
						{ label: t("legal.address"), value: host.address },
						{ label: t("legal.phone"), value: host.phone },
					])
				: html`<p>${t("legal.hostToFill")}</p>`,
		)}${section("sources", t("legal.sources"), html`<p class="text">${t("legal.sourcesText")}</p>`)}${section(
			"privacy",
			t("legal.privacy"),
			html`<div class="stack"><p class="text">${t("privacy")}</p><p class="text">${t("legal.privacyServer")}</p>${
				view.bookingUrl ? html`<p class="text">${t("legal.privacyBooking")}</p>` : null
			}</div>`,
		)}<p class="back"><a href="${links.home}">${t("homeLink")}</a></p>`,
	});
}

/** What every address without a site answers, the same whether it never had one or lost it. */
export async function siteNotFoundPage(): Promise<string> {
	const t = await texts();
	return html`<!doctype html>
<html lang="${CONTENT_LANGUAGES[PRACTICE_SITE_LOCALE]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${t("notFound.title")}</title>
</head>
<body>
<main>
<h1>${t("notFound.title")}</h1>
<p>${t("notFound.body")}</p>
</main>
</body>
</html>
`.toString();
}
