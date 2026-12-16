import { OPENING_KINDS } from "@apercura/core/openings";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { PublicTools } from "~/components/public-tools";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { localeOf } from "~/lib/institutional";
import { locumLabels } from "~/lib/locum-labels";
import { openingText } from "~/lib/opening-text";
import { OPENINGS_PAGE_PATH } from "~/lib/openings-page-path";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { pageMetadata } from "~/lib/seo";
import { getDb } from "~/server/db";
import { OPENING_LIMITS, openingsEnabled } from "~/server/openings/config";
import { type PublicOpening, publicOpenings } from "~/server/openings/public";
import { publicModules } from "~/server/public-modules";

/** Read for each request: an opening taken back is gone at once, not at the next rebuild. */
export const instant = false;

type Props = PageProps<"/[locale]/remplacement/cabinets-a-reprendre">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// French professions and French practices: France's pages only.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "OpeningsPage" });
	return pageMetadata({
		locale,
		href: OPENINGS_PAGE_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** One kind's openings by department, in the departments' order; those without one come last. */
function byDepartment(openings: readonly PublicOpening[]) {
	const groups = new Map<string, PublicOpening[]>();
	for (const opening of openings) {
		const code = opening.department?.code ?? "";
		groups.set(code, [...(groups.get(code) ?? []), opening]);
	}
	return [...groups].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a < b ? -1 : 1));
}

/**
 * The openings whose practice asked for everyone to read them, by kind and department: facts and a
 * text, without a name unless a succession's practice asked for it. Rendered on the server, with
 * no script of its own.
 */
export default async function PublicOpeningsPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	await connection();
	if (!openingsEnabled()) notFound();
	const t = await getTranslations({ locale, namespace: "OpeningsPage" });
	const openings = await publicOpenings(getDb(), Date.now());
	const trail: TrailItem[] = [{ label: t("title"), href: OPENINGS_PAGE_PATH }];
	const kinds = OPENING_KINDS.map((kind) => ({
		kind,
		openings: openings.filter((opening) => opening.kind === kind),
	})).filter((group) => group.openings.length > 0);
	return (
		<PublicPage locale={locale} href={OPENINGS_PAGE_PATH}>
			<PageGraph
				locale={locale}
				href={OPENINGS_PAGE_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
				meta={
					openings.length > 0 ? (
						<p className="max-w-[65ch] text-meta text-ink-muted">
							{openings.length === OPENING_LIMITS.publicPage
								? t("orderLatest", { count: openings.length })
								: t("order")}
						</p>
					) : null
				}
			>
				{kinds.length === 0 ? <p className="text-body text-ink">{t("none")}</p> : null}
				{kinds.map((group) => (
					<PageSection key={group.kind} id={`kind-${group.kind}`} title={t(`kinds.${group.kind}`)}>
						<div className={rhythm.blocks}>
							{byDepartment(group.openings).map(([code, found]) => (
								<div key={code} className={rhythm.section}>
									<h3 className="type-subtitle text-ink">
										{found[0]?.department
											? t("department", found[0].department)
											: t("noDepartment")}
									</h3>
									<ul className="flex flex-col gap-6">
										{found.map((opening) => (
											<OpeningItem key={opening.id} locale={locale} opening={opening} />
										))}
									</ul>
								</div>
							))}
						</div>
					</PageSection>
				))}
				<PageSection id="answer-heading" title={t("answer.heading")} intro={t("answer.body")}>
					<ul className="flex flex-col">
						<li>
							<TextLink
								href={getPathname({ href: "/pro", locale })}
								className={`${standaloneLink} text-body`}
							>
								{t("answer.claim")}
							</TextLink>
						</li>
						<li>
							<TextLink
								href={getPathname({ href: PRO_ROUTES.openings, locale })}
								className={`${standaloneLink} text-body`}
								rel="nofollow"
							>
								{t("answer.open")}
							</TextLink>
						</li>
					</ul>
				</PageSection>
				<PublicTools locale={locale} current={OPENINGS_PAGE_PATH} modules={publicModules()} />
			</PageFrame>
		</PublicPage>
	);
}

async function OpeningItem({ locale, opening }: { locale: Locale; opening: PublicOpening }) {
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
