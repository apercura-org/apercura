import "server-only";
import { LOCALE_PREFIXES, type Locale } from "~/i18n/locales";
import { escapeXml } from "./qr";
import { TOWN_CSS } from "./town-widget";
import { type FrameSize, type WidgetPage, widgetDocument } from "./widget";

/*
 * A territory's frame: the openings of its area on its own web site (a department's, an
 * intercommunal body's, a CPTS's). One document without a script, a cookie or an image, as a town's
 * frame is (~/lib/town-widget).
 */

/** The frame's path (`widgetPathPattern` in ~/lib/security-headers lets other sites frame it). */
export const territoryWidgetPath = (locale: Locale, slug: string): string =>
	`${LOCALE_PREFIXES[locale]}/widget/territoire/${slug}`;

/** As wide as a text column, and high enough for a handful of openings; a longer list scrolls. */
export const TERRITORY_FRAME_SIZE: FrameSize = { maxWidth: 720, height: 560 };

/** The frame's text, in its language and not escaped. */
export interface TerritoryWidget {
	title: string;
	openings: {
		heading: string;
		items: { title: string; details: string[] }[];
		/** Said when there is none, or when the page has more. */
		note: string | null;
	} | null;
	missions: { heading: string; text: string } | null;
	page: { url: string; label: string; newTab: string };
	signature: string;
}

export function territoryWidgetHtml(territory: TerritoryWidget, page: WidgetPage): string {
	const { openings, missions, page: link } = territory;
	const section = (id: string, heading: string, content: string) =>
		`<section aria-labelledby="${id}"><h2 id="${id}">${escapeXml(heading)}</h2>${content}</section>`;
	return widgetDocument(
		page,
		[
			`<h1>${escapeXml(territory.title)}</h1>`,
			openings
				? section(
						"openings",
						openings.heading,
						(openings.items.length > 0
							? `<ul class="items">${openings.items
									.map(
										({ title, details }) =>
											`<li><h3>${escapeXml(title)}</h3>${details.map((detail) => `<p class="muted">${escapeXml(detail)}</p>`).join("")}</li>`,
									)
									.join("")}</ul>`
							: "") + (openings.note ? `<p>${escapeXml(openings.note)}</p>` : ""),
					)
				: "",
			missions ? section("missions", missions.heading, `<p>${escapeXml(missions.text)}</p>`) : "",
			// A new tab: no page of the site may be framed.
			`<a class="link" href="${escapeXml(link.url)}" target="_blank" rel="noopener">${escapeXml(link.label)}<span class="hidden"> ${escapeXml(link.newTab)}</span></a>`,
			`<p class="muted small">${escapeXml(territory.signature)}</p>`,
		].join(""),
		TOWN_CSS,
	);
}
