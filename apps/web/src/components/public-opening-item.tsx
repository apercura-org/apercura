import { getFormatter, getTranslations } from "next-intl/server";
import { TextLink } from "~/components/text-link";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { locumLabels } from "~/lib/locum-labels";
import { openingText } from "~/lib/opening-text";
import { standaloneLink } from "~/lib/rhythm";
import type { PublicOpening } from "~/server/openings/public";

/** One opening as people without an account read it, under a heading of level 3. */
export async function PublicOpeningItem({
	locale,
	opening,
}: {
	locale: Locale;
	opening: PublicOpening;
}) {
	const t = await getTranslations({ locale, namespace: "OpeningsPage" });
	const text = openingText(
		await getTranslations({ locale, namespace: "Openings.common" }),
		await getFormatter({ locale }),
		await locumLabels(locale),
	);
	const { practitioner, town } = opening;
	const cost = text.cost(opening);
	const facts = [
		text.available(opening.available),
		opening.daysPerWeek === null ? null : text.days(opening.daysPerWeek),
		cost ? t("cost", { cost }) : null,
		opening.software ? t("software", { name: opening.software }) : null,
		opening.secretariat === null ? null : t("secretariat", { answer: String(opening.secretariat) }),
		opening.homeVisits === null ? null : t("homeVisits", { answer: String(opening.homeVisits) }),
	].filter((fact) => fact !== null);
	const occupation = text.occupation(opening.listingSlug);
	return (
		<li className="flex max-w-[70ch] flex-col gap-2">
			<h4 className="font-semibold text-body text-ink">
				{town ? t("item", { occupation, town }) : occupation}
			</h4>
			{practitioner ? (
				<p className="text-body text-ink">
					<TextLink
						href={getPathname({
							href: { pathname: "/praticien/[slug]", params: { slug: practitioner.slug } },
							locale,
						})}
						className={standaloneLink}
					>
						{practitioner.name}
					</TextLink>
					{practitioner.address ? <span className="block">{practitioner.address}</span> : null}
				</p>
			) : null}
			<ul className="flex flex-wrap gap-x-6 gap-y-1 text-body text-ink">
				{facts.map((fact) => (
					<li key={fact}>{fact}</li>
				))}
			</ul>
			{opening.description ? (
				<p className="whitespace-pre-line break-words text-body text-ink">{opening.description}</p>
			) : null}
		</li>
	);
}
