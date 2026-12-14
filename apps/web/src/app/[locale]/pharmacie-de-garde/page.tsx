import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { DutyGuideSections, marketTexts } from "~/components/duty/duty-guide";
import { DutyGuidePage } from "~/components/duty/duty-guide-page";
import { type CountLink, LinkColumns } from "~/components/link-columns";
import { PageSection } from "~/components/page-frame";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { countryText, placeName } from "~/lib/places";
import {
	type DutyGuideData,
	dutyGuideMetadata,
	getDutyGuideData,
	guideAreas,
	hubLocalChannels,
} from "~/server/duty-guide";
import { dutyContext, dutyMarketContext, dutyMetadata, liveMarket } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";

/**
 * A market's page of on-duty pharmacies. With a rota (Cyprus, Spain's and Italy's covered
 * provinces), who is on duty, by department, rendered for each request (`dutyContext`), then who
 * to ask elsewhere; without one, the guide (`DutyGuidePage`): how duty works, the official
 * channels, the emergency numbers and the departments with pharmacies, cached as the listings.
 */
export const instant = false;

type Props = PageProps<"/[locale]/pharmacie-de-garde">;

const href = "/pharmacie-de-garde" as const;

/** The departments (or regions) whose guide pages the hub links to, with their pharmacies. */
function areaLinks(locale: Locale, country: string, data: DutyGuideData): CountLink[] {
	return guideAreas(country, data.landing?.nearby ?? []).map((area) => ({
		key: area.id,
		label: placeName(area, locale),
		href: getPathname({
			href: { pathname: "/pharmacie-de-garde/[dept]", params: { dept: area.slug } },
			locale,
		}),
		count: area.practitionerCount,
	}));
}

async function resolve({ params }: Props) {
	const base = dutyMarketContext((await params).locale);
	const tSearch = await getTranslations({ locale: base.locale, namespace: "Search" });
	const country = countryText(
		tSearch(`markets.${base.country}` as "markets.CY"),
		base.country,
		base.locale,
	);
	const guide = await getDutyGuideData({
		country: base.country,
		department: null,
		place: null,
		isCity: false,
	});
	return { base, country, guide };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
	const { base, country, guide } = await resolve(props);
	if (base.market) {
		const context = await dutyContext(liveMarket(base));
		const data = await getDutyEntries(context.country, { kind: "market" }, context.day);
		return dutyMetadata({ context, href, place: country, data, hub: true });
	}
	const tm = await marketTexts(base.locale);
	const t = euphonic(
		await getTranslations({ locale: base.locale, namespace: "DutyInfo" }),
		base.locale,
	);
	const title = tm(`${base.country}.hubTitle`);
	return dutyGuideMetadata({
		locale: base.locale,
		country: base.country,
		href,
		titles: [t("brand", { title }), title],
		place: country,
		data: guide,
		indexable: true,
	});
}

export default async function DutyMarketPage(props: Props) {
	const { base, country, guide } = await resolve(props);
	const { locale } = base;
	setRequestLocale(locale);
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	const areas = areaLinks(locale, base.country, guide);
	if (base.market) {
		const context = await dutyContext(liveMarket(base));
		const data = await getDutyEntries(context.country, { kind: "market" }, context.day);
		const tDuty = await getTranslations({ locale, namespace: "Duty" });
		return (
			<DutyBoardPage
				locale={locale}
				country={context.country}
				market={context.market}
				href={href}
				trail={[{ label: tDuty("trail"), href }]}
				place={country}
				data={data}
				now={context.now}
				areas="department"
			>
				<DutyGuideSections
					locale={locale}
					country={base.country}
					guide={guide.guide}
					place={null}
					hub
				/>
				{areas.length > 0 ? (
					<PageSection
						id="guide-areas-heading"
						title={t("otherAreasHeading")}
						intro={t("otherAreasIntro")}
					>
						<LinkColumns
							items={areas}
							columns={3}
							count={(value) => t("count", { count: value })}
						/>
					</PageSection>
				) : null}
			</DutyBoardPage>
		);
	}
	return (
		<DutyGuidePage
			locale={locale}
			country={base.country}
			href={href}
			trail={[{ label: t("trail"), href }]}
			title={tm(`${base.country}.hubTitle`)}
			lead={t("hubLead")}
			notice={t("hubNotice")}
			place={null}
			data={guide}
			hub
			localChannels={guide.listingSlug ? [] : hubLocalChannels(base.country)}
			areas={{ heading: t("areasHeading"), intro: t("areasIntro"), items: areas }}
			links={[]}
		/>
	);
}
