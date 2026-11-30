import { BookletSearch } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { MARKET_COUNTRIES, marketOf, marketSegment } from "~/i18n/locales";
import { getPathname, type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { AudienceScript } from "./audience-script";
import { PageFrame } from "./page-frame";
import { PublicPage } from "./public-page";

/** Where a lost visitor can start again, in reading order. */
const WAYS_IN = [
	{ href: "/", key: "home" },
	{ href: "/annuaire", key: "directory" },
] as const satisfies readonly { href: Href; key: string }[];

/**
 * The 404 of a market's pages, in its locale: the header and footer of every page, the reason in
 * a sentence, the search (the plain GET form of the home, which ships no JavaScript: Next.js
 * sends a segment's not-found UI with every page under it), and the ways back in as plain
 * links, on the page frame.
 */
export async function NotFoundPage({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "ErrorPages.notFound" });
	const tSearch = await getTranslations({ locale, namespace: "Search" });

	return (
		<PublicPage locale={locale} href="/">
			{/*
			 * A 404 decided before the page streams reaches the browser as data and is rendered there,
			 * where the layout's /theme.js never runs: loaded again here (async, so React inserts and
			 * runs it), it applies the stored theme and shows the theme control.
			 */}
			<script async src="/theme.js" />
			{/* The same goes for the audience tracker, whose copy here also counts the 404. */}
			<AudienceScript notFound />
			<PageFrame title={t("title")} lead={t("body")}>
				<BookletSearch
					className="max-w-3xl"
					idPrefix="not-found-search"
					action={getPathname({ href: "/recherche", locale })}
					label={tSearch("label")}
					submitLabel={tSearch("submit")}
					fields={[
						{ name: "quoi", label: tSearch("who"), hint: tSearch("whoHint") },
						{
							name: "ou",
							label: tSearch("where"),
							hint: tSearch("whereHint"),
							autoComplete: "address-level2",
						},
					]}
					select={{
						name: "pays",
						label: tSearch("market"),
						defaultValue: marketSegment(marketOf(locale)),
						options: MARKET_COUNTRIES.map((country) => ({
							value: marketSegment(country),
							label: tSearch(`markets.${country}`),
						})),
					}}
				/>
				<section aria-labelledby="ways-in-heading" className={rhythm.section}>
					<h2 id="ways-in-heading" className={sectionTitle}>
						{t("nextHeading")}
					</h2>
					<ul className="flex flex-col">
						{WAYS_IN.map((item) => (
							<li key={item.key}>
								<Link href={item.href} className={`link ${standaloneLink} text-body font-semibold`}>
									{t(item.key)}
								</Link>
							</li>
						))}
					</ul>
				</section>
			</PageFrame>
		</PublicPage>
	);
}
