import "server-only";
import { paletteDarkHex, paletteHex } from "@apercura/ui/tokens";
import { LOCALE_PREFIXES, type Locale } from "~/i18n/locales";
import { escapeXml } from "./qr";

/*
 * What other sites paste, and the frames it shows there: a practitioner's link drawn as a button
 * and the `<iframe>` of their card (`/{locale}/widget/praticien/{slug}`), or a town's
 * (~/lib/town-widget). Plain HTML without a script, an image or a cookie. A frame is a document of
 * its own, outside the site's layout: no font, no stylesheet and no JavaScript to load on somebody
 * else's page. Never imported by a client component: its palette would join the colours every page
 * with a map downloads.
 */

/** `?theme=` of the card; `auto` follows the visitor's device. */
export const WIDGET_THEMES = ["light", "dark", "auto"] as const;
export type WidgetTheme = (typeof WIDGET_THEMES)[number];

export function widgetThemeOf(value: string | null): WidgetTheme {
	return WIDGET_THEMES.find((theme) => theme === value) ?? "auto";
}

/** The card's path (`widgetPathPattern` in ~/lib/security-headers lets other sites frame it). */
export function widgetPath(locale: Locale, slug: string): string {
	return `${LOCALE_PREFIXES[locale]}/widget/praticien/${slug}`;
}

/**
 * The frame's height: a fixed one, as a frame cannot size itself without a script. It holds a
 * card with every line at 320 px wide; a longer one scrolls.
 */
export const WIDGET_HEIGHT = 400;
const CARD_SIZE: FrameSize = { maxWidth: 480, height: WIDGET_HEIGHT };

/** A frame's size on the host's page, in pixels: as wide as its column, to a point. */
export interface FrameSize {
	maxWidth: number;
	height: number;
}

const FONT_FAMILY = "system-ui,-apple-system,sans-serif";

/** Inline and `!important`: the host page's stylesheet cannot undo them. */
const inlineStyle = (declarations: Readonly<Record<string, string>>) =>
	Object.entries(declarations)
		.map(([property, value]) => `${property}:${value}!important`)
		.join(";");

/**
 * No `outline`: the host's, or the browser's, focus ring stays. The spacing of the text is not
 * `!important`: a visitor's own stylesheet must be able to widen it (WCAG 1.4.12).
 */
const BUTTON_STYLE = `${inlineStyle({
	display: "inline-block",
	"box-sizing": "border-box",
	width: "auto",
	"max-width": "100%",
	height: "auto",
	"min-height": "48px",
	margin: "0",
	padding: "11px 20px",
	// Drawn in the text's colour where the visitor forces their own colours.
	border: `2px solid ${paletteHex.stamp}`,
	"border-radius": "8px",
	background: paletteHex.stamp,
	color: paletteHex.paper,
	"font-family": FONT_FAMILY,
	"font-size": "16px",
	"font-style": "normal",
	"font-weight": "600",
	"text-align": "center",
	"text-decoration": "none",
	"text-indent": "0",
	"text-shadow": "none",
	"text-transform": "none",
	"white-space": "normal",
	opacity: "1",
	visibility: "visible",
})};line-height:1.4;letter-spacing:normal`;

const frameStyle = ({ maxWidth, height }: FrameSize) =>
	inlineStyle({
		display: "block",
		"box-sizing": "border-box",
		width: "100%",
		"max-width": `${maxWidth}px`,
		height: `${height}px`,
		border: `1px solid ${paletteHex.fieldEdge}`,
		"border-radius": "12px",
	});

/** The link drawn as a button. */
export function buttonSnippet({ url, label }: { url: string; label: string }): string {
	return `<a href="${escapeXml(url)}" style="${BUTTON_STYLE}">${escapeXml(label)}</a>`;
}

/** The bare link, drawn as the links of the site that pastes it. */
export function linkSnippet({ url, label }: { url: string; label: string }): string {
	return `<a href="${escapeXml(url)}">${escapeXml(label)}</a>`;
}

/** A card's or a town's frame. Without a referrer: Apercura does not learn which site shows it. */
export function cardSnippet({
	url,
	title,
	theme,
	size = CARD_SIZE,
}: {
	url: string;
	title: string;
	theme: WidgetTheme;
	size?: FrameSize;
}): string {
	return `<iframe src="${escapeXml(`${url}?theme=${theme}`)}" title="${escapeXml(title)}" width="${size.maxWidth}" height="${size.height}" loading="lazy" referrerpolicy="no-referrer" style="${frameStyle(size)}"></iframe>`;
}

/** The card's text, in its language and not escaped. */
export interface WidgetCard {
	name: string;
	profession: string;
	address: string | null;
	absences: string[];
	facts: { label: string; values: string[] }[];
	/** Online booking is open without a free time. */
	note: string | null;
	link: { url: string; label: string; newTab: string };
	signature: string;
}

const colorsOf = (
	palette: Pick<
		typeof paletteHex | typeof paletteDarkHex,
		"paper" | "ink" | "inkMuted" | "ruleSoft" | "stamp"
	>,
	onStamp: string,
) =>
	`--paper:${palette.paper};--ink:${palette.ink};--muted:${palette.inkMuted};--rule:${palette.ruleSoft};--stamp:${palette.stamp};--on-stamp:${onStamp}`;
const LIGHT = `color-scheme:light;${colorsOf(paletteHex, paletteHex.paper)}`;
const DARK = `color-scheme:dark;${colorsOf(paletteDarkHex, paletteDarkHex.paperShade)}`;

const THEME_CSS: Record<WidgetTheme, string> = {
	light: `:root{${LIGHT}}`,
	dark: `:root{${DARK}}`,
	auto: `:root{${LIGHT}}@media(prefers-color-scheme:dark){:root{${DARK}}}`,
};

const CARD_CSS = [
	"*{box-sizing:border-box;margin:0;padding:0}",
	`body{background:var(--paper);color:var(--ink);font:16px/1.4 ${FONT_FAMILY};overflow-wrap:anywhere}`,
	"main{display:flex;flex-direction:column;gap:12px;min-height:100vh;padding:16px}",
	"h1{font-size:20px;line-height:1.25}",
	"ul{list-style:none}",
	"dt,.muted{color:var(--muted)}",
	"dt,.signature{font-size:14px}",
	"dd+dt{margin-top:8px}",
	"dd{font-variant-numeric:tabular-nums}",
	".absence{font-weight:600}",
	".link{display:block;margin-top:auto;padding:11px 16px;border:2px solid var(--stamp);border-radius:8px;background:var(--stamp);color:var(--on-stamp);font-weight:600;line-height:22px;text-align:center;text-decoration:none}",
	".link:hover{text-decoration:underline}",
	".link:focus-visible{outline:3px solid var(--stamp);outline-offset:2px}",
	".hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
	".signature{text-align:center}",
].join("");

/** What a frame's document says of itself: its language, its theme and its name. */
export interface WidgetPage {
	lang: string;
	theme: WidgetTheme;
	title: string;
}

/**
 * The whole document: its own style (the frames' common one, then `css`) and `content` (HTML),
 * nothing to load or run.
 */
export function widgetDocument(
	{ lang, theme, title }: WidgetPage,
	content: string,
	css = "",
): string {
	return [
		`<!DOCTYPE html><html lang="${escapeXml(lang)}"><head><meta charset="utf-8">`,
		'<meta name="viewport" content="width=device-width,initial-scale=1">',
		'<meta name="robots" content="noindex">',
		`<title>${escapeXml(title)}</title><style>${THEME_CSS[theme]}${CARD_CSS}${css}</style></head>`,
		`<body><main>${content}</main></body></html>`,
	].join("");
}

export function widgetCardHtml(card: WidgetCard, page: WidgetPage): string {
	const { link } = card;
	return widgetDocument(
		page,
		[
			`<div><h1>${escapeXml(card.name)}</h1><p class="muted">${escapeXml(card.profession)}</p></div>`,
			card.address ? `<p>${escapeXml(card.address)}</p>` : "",
			card.absences.length > 0
				? `<ul class="absence">${card.absences.map((text) => `<li>${escapeXml(text)}</li>`).join("")}</ul>`
				: "",
			card.facts.length > 0
				? `<dl>${card.facts.map(({ label, values }) => `<dt>${escapeXml(label)}</dt>${values.map((value) => `<dd>${escapeXml(value)}</dd>`).join("")}`).join("")}</dl>`
				: "",
			card.note ? `<p>${escapeXml(card.note)}</p>` : "",
			// A new tab: no page it leads to may be framed.
			`<a class="link" href="${escapeXml(link.url)}" target="_blank" rel="noopener">${escapeXml(link.label)}<span class="hidden"> ${escapeXml(link.newTab)}</span></a>`,
			`<p class="muted signature">${escapeXml(card.signature)}</p>`,
		].join(""),
	);
}

/** The neutral frame of a page that is not there: it names nobody. */
export function widgetMissingHtml(text: string, page: WidgetPage): string {
	return widgetDocument(page, `<p>${escapeXml(text)}</p>`);
}

/** The answer of a frame's route handler: its document, and nothing else. */
export const widgetResponse = (html: string, status: 200 | 404) =>
	new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } });
