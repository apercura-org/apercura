import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { dutyContext, dutyMarketContext, dutyMetadata } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";

/**
 * The pharmacies on duty of a market with a rota (Cyprus), by district; 404 elsewhere. Rendered
 * for each request: the status is decided before anything is sent, and "on duty now" is the
 * request's time (`dutyContext`).
 */
export const instant = false;

type Props = PageProps<"/[locale]/pharmacie-de-garde">;

async function resolve({ params }: Props) {
	const context = await dutyContext(dutyMarketContext((await params).locale));
	const data = await getDutyEntries(context.country, { kind: "market" }, context.day);
	const tSearch = await getTranslations({ locale: context.locale, namespace: "Search" });
	const place = tSearch(`markets.${context.country}` as "markets.CY");
	return { context, data, place, href: "/pharmacie-de-garde" as const };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
	const { context, data, place, href } = await resolve(props);
	return dutyMetadata({ context, href, place, data });
}

export default async function DutyMarketPage(props: Props) {
	const { context, data, place, href } = await resolve(props);
	setRequestLocale(context.locale);
	const t = await getTranslations({ locale: context.locale, namespace: "Duty" });
	return (
		<DutyBoardPage
			locale={context.locale}
			country={context.country}
			market={context.market}
			href={href}
			trail={[{ label: t("trail"), href }]}
			place={place}
			data={data}
			now={context.now}
			areas="department"
		/>
	);
}
