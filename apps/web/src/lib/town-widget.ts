import "server-only";
import { LOCALE_PREFIXES, type Locale } from "~/i18n/locales";
import { localizedSlugPath } from "./localized-slugs";
import { escapeXml } from "./qr";
import { type FrameSize, type WidgetPage, widgetDocument } from "./widget";

/*
 * A town's frame: its health professionals counted by profession, its pharmacies on duty (or who
 * to ask) and the emergency numbers, on the web site of a town hall, an intercommunality or a
 * tourist office. One document without a script, as a practitioner's card is (~/lib/widget).
 */

/**
 * The frame's path: the directory page's slugs, in the page's language
 * (`/fr/widget/commune/75-paris`, `/ch-fr/widget/commune/geneve/…`). A city that is its own
 * department (Paris, Berlin) has the department's, as in the directory.
 */
export function townWidgetPath(
	locale: Locale,
	departmentSlug: string,
	placeSlug: string | null,
): string {
	const slugs = placeSlug === null ? departmentSlug : `${departmentSlug}/${placeSlug}`;
	return localizedSlugPath(`${LOCALE_PREFIXES[locale]}/widget/commune/${slugs}`);
}

/** As wide as a text column, and high enough for the numbers and the first professions. */
export const TOWN_FRAME_SIZE: FrameSize = { maxWidth: 720, height: 720 };

/** The professions a town's frame shows at once, the busiest first; the others unfold. */
const LISTINGS_SHOWN = 8;

/** A link of the frame: `tel:` and `sms:` open in place, a page in a new tab. */
interface FrameLink {
	url: string;
	label: string;
}

/** What the frame says of the pharmacies on duty: the rota's, or the official services to ask. */
export type TownDuty = { heading: string; link: FrameLink; notice: string } & (
	| {
			kind: "live";
			/** The time of the request, in words. */
			now: string;
			pharmacies: {
				name: string;
				url: string | null;
				when: string;
				address: string | null;
				phone: FrameLink | null;
				noPhone: string;
			}[];
			/** Said when none is on duty: that none is, and the next one. */
			none: string[];
			/** What the rota does not say, one text per rota. */
			notes: string[];
			sourceLabel: string;
			sources: FrameLink[];
			updated: { label: string; text: string } | null;
	  }
	| {
			kind: "guide";
			channels: { label: string; details: string[]; links: FrameLink[] }[];
	  }
);

/** The frame's text, in its language and not escaped. */
export interface TownWidget {
	title: string;
	/** How many pages the town has, or that it has none. */
	lead: string;
	emergency: {
		heading: string;
		numbers: { number: string; dial: string | null; label: string; detail: string | null }[];
	} | null;
	duty: TownDuty | null;
	listings: { heading: string; items: { label: string; count: string; url: string }[] };
	/** Names the disclosure of the listings after the first ones. */
	others: (count: number) => string;
	/** The public page the frame sums up; for a town without a page, the nearest one above it. */
	page: FrameLink;
	source: { label: string; names: string[]; data: FrameLink };
	newTab: string;
}

/** The style of a frame made of sections and lists, a territory's too (~/lib/territory-widget). */
export const TOWN_CSS = [
	"main{gap:24px;min-height:0}",
	"h2{font-size:17px;line-height:1.3;margin-bottom:4px}",
	"h3{font-size:16px}",
	"a{color:inherit}",
	"a:focus-visible,summary:focus-visible{outline:3px solid var(--stamp);outline-offset:2px;border-radius:4px}",
	"section>p+p,li>p+p{margin-top:2px}",
	".tap{display:inline-flex;align-items:center;min-height:44px;font-weight:600;text-underline-offset:3px}",
	".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:0 24px}",
	".numbers{grid-template-columns:repeat(auto-fill,minmax(min(100%,132px),1fr));gap:4px 16px;align-items:start}",
	".numbers .tap{font-size:20px;font-variant-numeric:tabular-nums}",
	".numbers li>span:not(.tap){display:block;font-size:14px}",
	".grid>li.row{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid var(--rule)}",
	".row .muted{flex:none;max-width:50%;font-size:14px;text-align:end}",
	".items>li{padding:8px 0;border-bottom:1px solid var(--rule)}",
	"summary{display:list-item;padding:11px 0;font-weight:600;line-height:22px;cursor:pointer}",
	".small{font-size:14px}",
	".links{display:flex;flex-wrap:wrap;gap:0 20px}",
	".link{margin-top:0}",
].join("");

const text = (value: string, className?: string) =>
	`<p${className ? ` class="${className}"` : ""}>${escapeXml(value)}</p>`;

const section = (heading: string, id: string, content: string) =>
	`<section aria-labelledby="${id}"><h2 id="${id}">${escapeXml(heading)}</h2>${content}</section>`;

export function townWidgetHtml(town: TownWidget, page: WidgetPage): string {
	// No page of the site may be framed: each opens in a tab of its own.
	const link = ({ url, label }: FrameLink, className = "tap") =>
		/^https?:/.test(url)
			? `<a class="${className}" href="${escapeXml(url)}" target="_blank" rel="noopener"><span>${escapeXml(label)}<span class="hidden"> ${escapeXml(town.newTab)}</span></span></a>`
			: `<a class="${className}" href="${escapeXml(url)}">${escapeXml(label)}</a>`;

	const emergency = ({ heading, numbers }: NonNullable<TownWidget["emergency"]>) =>
		section(
			heading,
			"emergency",
			`<ul class="grid numbers">${numbers
				.map(
					({ number, dial, label, detail }) =>
						`<li>${dial ? link({ url: `tel:${dial}`, label: number }) : `<span class="tap">${escapeXml(number)}</span>`}<span>${escapeXml(label)}</span>${detail ? `<span class="muted">${escapeXml(detail)}</span>` : ""}</li>`,
				)
				.join("")}</ul>`,
		);

	const duty = (block: TownDuty) => {
		const lines =
			block.kind === "guide"
				? [
						`<ul class="items">${block.channels
							.map(
								(channel) =>
									`<li><h3>${escapeXml(channel.label)}</h3>${channel.details.map((detail) => text(detail)).join("")}${channel.links.length > 0 ? `<p class="links">${channel.links.map((item) => link(item)).join("")}</p>` : ""}</li>`,
							)
							.join("")}</ul>`,
					]
				: [
						text(block.now, "muted"),
						block.pharmacies.length > 0
							? `<ul class="items">${block.pharmacies
									.map(
										({ name, url, when, address, phone, noPhone }) =>
											`<li><h3>${url ? link({ url, label: name }) : escapeXml(name)}</h3>${text(when)}${address ? text(address, "muted") : ""}<p>${phone ? link(phone) : escapeXml(noPhone)}</p></li>`,
									)
									.join("")}</ul>`
							: block.none.map((line) => text(line)).join(""),
						...block.notes.map((note) => text(note, "muted small")),
						`<p class="muted small links"><span class="tap">${escapeXml(block.sourceLabel)}</span>${block.sources.map((source) => link(source)).join("")}</p>`,
						block.updated
							? text(`${block.updated.label} ${block.updated.text}`, "muted small")
							: "",
					];
		return section(
			block.heading,
			"duty",
			[text(block.notice), ...lines, `<p>${link(block.link)}</p>`].join(""),
		);
	};

	const rows = (items: TownWidget["listings"]["items"]) =>
		`<ul class="grid">${items
			.map(
				({ label, count, url }) =>
					`<li class="row">${link({ url, label })}<span class="muted">${escapeXml(count)}</span></li>`,
			)
			.join("")}</ul>`;
	const { heading, items } = town.listings;
	const others = items.slice(LISTINGS_SHOWN);

	return widgetDocument(
		page,
		[
			`<div><h1>${escapeXml(town.title)}</h1>${text(town.lead)}</div>`,
			town.emergency ? emergency(town.emergency) : "",
			items.length > 0
				? section(
						heading,
						"listings",
						rows(items.slice(0, LISTINGS_SHOWN)) +
							(others.length > 0
								? `<details><summary>${escapeXml(town.others(others.length))}</summary>${rows(others)}</details>`
								: ""),
					)
				: "",
			town.duty ? duty(town.duty) : "",
			link(town.page, "link"),
			`<p class="muted small">${escapeXml([town.source.label, town.source.names.join(" · ")].join(" "))}<br>${link(town.source.data)}</p>`,
		].join(""),
		TOWN_CSS,
	);
}
