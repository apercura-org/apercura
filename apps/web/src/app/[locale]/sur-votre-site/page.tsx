import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClientIsland } from "~/components/client-island";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { TownEmbed } from "~/components/town-embed/town-embed";
import { Trail, type TrailItem } from "~/components/trail";
import { CATALOG_LANGUAGES, LOCALE_TAGS, LOCALES, marketOf } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import { localeOf } from "~/lib/institutional";
import { standaloneLink } from "~/lib/rhythm";
import { crossMarketAlternates, pageMetadata } from "~/lib/seo";

export const ensureStatic = "navigation";

const HREF = "/sur-votre-site" as const;

/** The messages the form reads in the browser. */
const FORM_MESSAGES = [
	"TownEmbed.form",
	"SearchForm.searching",
	"SearchForm.department",
	"SearchForm.region",
	"Share.copy",
	"Share.copied",
	"Share.copyFailed",
	"Share.badgePreview",
	"Share.site.themeAuto",
	"Share.site.hint",
	"Site.theme",
];

type Props = PageProps<"/[locale]/sur-votre-site">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	const t = await getTranslations({ locale, namespace: "TownEmbed" });
	return pageMetadata({
		locale,
		href: HREF,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
		languages: crossMarketAlternates(HREF),
	});
}

/**
 * What a town hall, or anyone else, pastes on its own site to list a town's health professionals:
 * the form that prepares the snippet, then what the frame shows (~/lib/town-widget). Its own
 * policy lets it preview the frame (~/proxy): the links to it load it in full.
 */
export default async function TownEmbedPage({ params }: Props) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "TownEmbed" });
	const tDirectory = await getTranslations({ locale, namespace: "Directory" });
	const tLocale = await getTranslations({ locale, namespace: "LocaleSwitcher" });
	const trail: TrailItem[] = [
		{ label: tDirectory("title"), href: "/annuaire" },
		{ label: t("title"), href: HREF },
	];
	const languages = LOCALES.filter((item) => marketOf(item) === marketOf(locale)).map((item) => ({
		locale: item,
		tag: LOCALE_TAGS[item],
		name: tLocale("locale", { locale: CATALOG_LANGUAGES[item] }),
	}));
	const paragraph = "max-w-[65ch] text-body text-ink";

	return (
		<PublicPage locale={locale} href={HREF}>
			<PageGraph
				locale={locale}
				href={HREF}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<PageSection id="code-heading" title={t("formHeading")}>
					{/* /theme.js marks the document `data-js`: without it, a plain link is the way. */}
					<div className="[html[data-js]_&]:hidden">
						<p className={paragraph}>{t("noScript")}</p>
						<Link href="/annuaire" className={`link ${standaloneLink}`}>
							{tDirectory("title")}
						</Link>
					</div>
					<div className="hidden [html[data-js]_&]:block">
						<ClientIsland locale={locale} namespaces={FORM_MESSAGES}>
							<TownEmbed locale={locale} languages={languages} />
						</ClientIsland>
					</div>
				</PageSection>

				<PageSection id="shows-heading" title={t("showsHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{(t.raw("shows") as string[]).map((text) => (
							<li key={text}>{text}</li>
						))}
					</ul>
				</PageSection>

				<PageSection id="who-heading" title={t("whoHeading")}>
					<p className={paragraph}>{t("who")}</p>
				</PageSection>

				<PageSection id="visitors-heading" title={t("visitorsHeading")}>
					<p className={paragraph}>{t("visitors")}</p>
				</PageSection>
			</PageFrame>
		</PublicPage>
	);
}
