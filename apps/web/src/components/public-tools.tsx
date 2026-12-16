import { getTranslations } from "next-intl/server";
import { PageSection } from "~/components/page-frame";
import { TextLink } from "~/components/text-link";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { CONTRACT_GENERATOR_PATH } from "~/lib/locum-contract-path";
import { OPENINGS_PAGE_PATH } from "~/lib/openings-page-path";
import type { PublicModule } from "~/lib/public-modules";
import { FEE_SPLIT_PATH } from "~/lib/retrocession-path";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/**
 * France's public tools for locums and practices, the current page left out: the fee split
 * calculator, then the pages of the modules switched on (the address of the others answers 404).
 * Nothing at all when none is left.
 */
export async function PublicTools({
	locale,
	current,
	modules,
}: {
	locale: Locale;
	/** The tool this page is, when it is one. */
	current?: string;
	/** Never read from the environment here: a static page would keep the build's. */
	modules: readonly PublicModule[];
}) {
	const t = await getTranslations({ locale });
	const tools = (
		[
			{
				href: FEE_SPLIT_PATH,
				name: t("Retrocession.page.title"),
				text: t("PublicTools.feeSplit"),
				on: true,
			},
			{
				href: CONTRACT_GENERATOR_PATH,
				name: t("LocumContract.page.title"),
				text: t("PublicTools.contract"),
				on: modules.includes("contracts"),
			},
			{
				href: OPENINGS_PAGE_PATH,
				name: t("OpeningsPage.title"),
				text: t("PublicTools.openings"),
				on: modules.includes("openings"),
			},
		] as const
	).filter((tool) => tool.on && tool.href !== current);
	if (tools.length === 0) return null;
	return (
		<PageSection id="tools-heading" title={t("PublicTools.heading")}>
			<ul className={rhythm.section}>
				{tools.map(({ href, name, text }) => (
					<li key={href} className="max-w-[65ch] text-body text-ink">
						<TextLink href={getPathname({ locale, href })} className={standaloneLink}>
							{name}
						</TextLink>
						<p>{text}</p>
					</li>
				))}
			</ul>
		</PageSection>
	);
}
