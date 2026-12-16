import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import { getPathname, type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { editorialFor } from "~/lib/editorial/catalog";
import { LINKS } from "~/lib/links";
import { ThemeSwitch } from "./theme-switch";

/** Pages listed on the back cover, in reading order. */
const FOOTER_LINKS = [
	{ href: "/annuaire", key: "directory" },
	{ href: "/guides", key: "guides" },
	{ href: "/a-propos", key: "about" },
	{ href: "/open-source", key: "openSource" },
	{ href: "/donnees", key: "data" },
	{ href: "/accessibilite", key: "accessibility" },
	{ href: "/confidentialite", key: "privacy" },
	{ href: "/mentions-legales", key: "legal" },
	{ href: "/conditions", key: "terms" },
] as const satisfies readonly { href: Href; key: string }[];

const footerLink =
	"inline-flex min-h-11 items-center text-meta text-ink-muted underline decoration-1 underline-offset-[0.25em] hover:text-ink";

/**
 * The foot of every page, one muted block: what holds for every page, the site's pages in one
 * wrapped row, the licence and the theme.
 */
export async function SiteFooter({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "Site" });
	const tEditorial = await getTranslations({ locale, namespace: "Editorial" });
	const tTown = await getTranslations({ locale, namespace: "TownEmbed" });
	return (
		<footer className="surface-paper mt-auto">
			<div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 pt-16 pb-10 sm:px-8">
				<p className="text-meta text-ink-muted">
					<span className="font-semibold text-ink">{t("wordmark")}</span> · {t("footer.free")}{" "}
					{t("footer.noAds")}
				</p>
				<nav aria-label={t("footerNav.label")}>
					<ul className="flex flex-wrap gap-x-6">
						{FOOTER_LINKS.filter(
							// The guides are French articles: France's pages only.
							(item) =>
								item.href !== "/guides" ||
								marketOf(locale) === "FR" ||
								editorialFor(locale).length > 0,
						).map((item) => (
							<li key={item.key}>
								<Link href={item.href} className={footerLink}>
									{item.href === "/guides" && marketOf(locale) !== "FR"
										? tEditorial("title")
										: t(`footerNav.${item.key}`)}
								</Link>
							</li>
						))}
						<li>
							{/* Loaded in full: the page's own policy lets it preview a frame (~/proxy). */}
							<a href={getPathname({ href: "/sur-votre-site", locale })} className={footerLink}>
								{tTown("footer")}
							</a>
						</li>
						<li>
							{/* The international home, outside the locales (and in English): a plain link. */}
							<a href="/" hrefLang="en" className={footerLink}>
								{t("footerNav.international")}
							</a>
						</li>
						<li>
							<a href={LINKS.repository} className={footerLink}>
								{t("footer.license")}
								<span className="sr-only"> ({t("externalLink")})</span>
							</a>
						</li>
					</ul>
				</nav>
				<ThemeSwitch
					label={t("theme.label")}
					names={{ light: t("theme.light"), dark: t("theme.dark"), system: t("theme.system") }}
				/>
			</div>
		</footer>
	);
}
