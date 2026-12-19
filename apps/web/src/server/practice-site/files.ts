import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getTranslations } from "next-intl/server";
import { serverEnv } from "~/env";
import { legalFacts } from "~/lib/legal";
import { getStorage, storageConfigured } from "../storage";
import { PRACTICE_SITE_LOCALE } from "./config";
import {
	type SiteHost,
	type SiteLinks,
	siteHomePage,
	siteLegalPage,
	siteNotFoundPage,
} from "./document";
import { type SiteFont, siteFontFile } from "./font-files";
import { PRACTICE_SITE_FILES, PRACTICE_SITE_ROBOTS, type PracticeSitePath } from "./paths";
import type { LoadedPracticeSite } from "./read";
import { siteStylesheet } from "./stylesheet";
import { practiceSiteView } from "./view";
import { storedZip, type ZipEntry } from "./zip";

/**
 * A site loads its one stylesheet, its photo and its two font files from its own address, and
 * nothing else from anywhere: no script may run, even one a text would smuggle in.
 */
export const PRACTICE_SITE_CSP =
	"default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Fonts are named relatively: the stylesheet is the same on the instance and in the export. */
const stylesheet = (site: LoadedPracticeSite) =>
	siteStylesheet(site.settings.theme, (file) => file);

const version = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 10);

/** The links of a site served under `base` (`""` at the root of its host). */
function servedLinks(site: LoadedPracticeSite, base: string): SiteLinks {
	return {
		home: base || "/",
		legal: `${base}/mentions-legales`,
		stylesheet: `${base}/style.css?v=${version(stylesheet(site))}`,
		photo: `${base}/photo.webp?v=${version(site.page.payload.profile?.photoKey ?? "")}`,
	};
}

const fonts = new Map<SiteFont, Promise<Uint8Array<ArrayBuffer>>>();

/** A font file of the interface (SIL OFL 1.1), read once. */
function font(file: SiteFont): Promise<Uint8Array<ArrayBuffer>> {
	let bytes = fonts.get(file);
	if (!bytes) {
		// Not traced from here (that would pull in the whole app): next.config.ts includes the files.
		bytes = readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), siteFontFile(file))).then(
			(content) => new Uint8Array(content),
		);
		bytes.catch(() => fonts.delete(file));
		fonts.set(file, bytes);
	}
	return bytes;
}

async function photo(site: LoadedPracticeSite): Promise<Uint8Array<ArrayBuffer> | null> {
	const key = site.page.payload.profile?.photoKey;
	if (!key || !storageConfigured()) return null;
	const object = await getStorage().get(key);
	return object ? new Uint8Array(object.body) : null;
}

function instanceHost(): SiteHost {
	const { hostName, hostAddress, hostPhone } = legalFacts(serverEnv);
	return { name: hostName.value, address: hostAddress.value, phone: hostPhone.value };
}

function answer(
	body: string | Uint8Array<ArrayBuffer>,
	contentType: string,
	cacheControl: string,
	options: { status?: number; indexable?: boolean } = {},
): Response {
	return new Response(body, {
		status: options.status ?? 200,
		headers: {
			"Content-Type": contentType,
			"Cache-Control": cacheControl,
			"Content-Security-Policy": PRACTICE_SITE_CSP,
			"Cross-Origin-Resource-Policy": "same-origin",
			...(options.indexable ? {} : { "X-Robots-Tag": "noindex" }),
		},
	});
}

/** The pages are read again at each visit: a correction or a withdrawal shows at once. */
const HTML = ["text/html; charset=utf-8", "private, no-cache"] as const;

/** One file of a site, as the instance serves it. */
export async function practiceSiteFile(
	site: LoadedPracticeSite,
	file: PracticeSitePath,
	options: {
		/** Path the site is served under, without a trailing slash. */
		base: string;
		/** The site's address on its own host when that is where it is read, else null: `noindex`. */
		canonical: string | null;
		/** The site's public address, for its structured data. */
		url: string;
		preview?: boolean;
	},
): Promise<Response> {
	const { base, ...rest } = options;
	const indexable = options.canonical !== null;
	switch (PRACTICE_SITE_FILES[file]) {
		case "stylesheet":
			// Nothing about anyone, and its address changes with its content.
			return answer(stylesheet(site), "text/css; charset=utf-8", "public, max-age=86400");
		case "font":
			return answer(await font(file as SiteFont), "font/woff2", "public, max-age=604800");
		case "photo": {
			const image = await photo(site);
			return image ? answer(image, "image/webp", "private, max-age=3600") : practiceSiteNotFound();
		}
		default: {
			const view = await practiceSiteView(
				site.settings,
				site.page,
				site.schedule,
				site.announcements,
			);
			const document = {
				view,
				links: servedLinks(site, base),
				host: instanceHost(),
				...rest,
			};
			const page = await (file === "" ? siteHomePage(document) : siteLegalPage(document));
			return answer(page, ...HTML, { indexable });
		}
	}
}

export async function practiceSiteNotFound(): Promise<Response> {
	return answer(await siteNotFoundPage(), ...HTML, { status: 404 });
}

/** The same site as files to put on any host: relative links, no structured data, no script. */
export async function practiceSiteArchive(
	site: LoadedPracticeSite,
): Promise<Uint8Array<ArrayBuffer>> {
	const [view, image, t] = await Promise.all([
		practiceSiteView(site.settings, site.page, site.schedule, site.announcements),
		photo(site),
		getTranslations({ locale: PRACTICE_SITE_LOCALE, namespace: "PracticeSite.readme" }),
	]);
	const document = {
		// Without its file, the photo would be a broken image; the days ahead by date would be
		// wrong from tomorrow in files nobody refreshes.
		view: {
			...view,
			photoKey: image ? view.photoKey : null,
			content: {
				...view.content,
				hours: view.content.hours?.map((place) => ({ ...place, upcoming: null })) ?? null,
			},
		},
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
	const readme = [
		t("title", { name: view.name }),
		t("files"),
		t("host"),
		t("legal"),
		t("live"),
		t("booking"),
		t("fonts"),
	];
	const text = (value: string) => new TextEncoder().encode(value);
	const entries: ZipEntry[] = [
		{ name: "index.html", content: text(await siteHomePage(document)) },
		{ name: "mentions-legales.html", content: text(await siteLegalPage(document)) },
		{ name: "style.css", content: text(stylesheet(site)) },
		...(image ? [{ name: "photo.webp", content: image }] : []),
		{ name: "allo-latin.woff2", content: await font("allo-latin.woff2") },
		{ name: "allo-latin-ext.woff2", content: await font("allo-latin-ext.woff2") },
		{ name: "OFL.txt", content: await font("OFL.txt") },
		{ name: "robots.txt", content: text(PRACTICE_SITE_ROBOTS) },
		{ name: "README.txt", content: text(`${readme.join("\n\n")}\n`) },
	];
	return storedZip(entries);
}
