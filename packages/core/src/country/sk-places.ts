/**
 * Slovakia's regions with fixed names: its eight self-governing regions (samosprávne kraje,
 * vyššie územné celky), the market's regions, above its 79 districts (okresy, its departments)
 * and its municipalities (obce, its communes). Plain data with no other import.
 */

/**
 * The eight regions of Slovakia, by their NUTS 3 code (`SK032`), each named as it names itself
 * (`Banskobystrický kraj`) with the slug of that name, the first digit of its districts' codes in
 * the Statistical Office's register (`6` for `601` Banská Bystrica … `613` Žiar nad Hronom), and
 * GeoNames' code of the same region (its first-level division, `01`).
 */
export const SK_REGIONS: Readonly<
	Record<string, { name: string; slug: string; districtDigit: string; geonames: string }>
> = {
	SK010: {
		name: "Bratislavský kraj",
		slug: "bratislavsky-kraj",
		districtDigit: "1",
		geonames: "02",
	},
	SK021: { name: "Trnavský kraj", slug: "trnavsky-kraj", districtDigit: "2", geonames: "07" },
	SK022: { name: "Trenčiansky kraj", slug: "trenciansky-kraj", districtDigit: "3", geonames: "06" },
	SK023: { name: "Nitriansky kraj", slug: "nitriansky-kraj", districtDigit: "4", geonames: "04" },
	SK031: { name: "Žilinský kraj", slug: "zilinsky-kraj", districtDigit: "5", geonames: "08" },
	SK032: {
		name: "Banskobystrický kraj",
		slug: "banskobystricky-kraj",
		districtDigit: "6",
		geonames: "01",
	},
	SK041: { name: "Prešovský kraj", slug: "presovsky-kraj", districtDigit: "7", geonames: "05" },
	SK042: { name: "Košický kraj", slug: "kosicky-kraj", districtDigit: "8", geonames: "03" },
};

/** The region of a district by its three-digit code (`604` → `SK032`), or null. */
export function skRegionOfDistrict(districtCode: string): string | null {
	if (!/^[1-8]\d{2}$/.test(districtCode)) return null;
	const digit = districtCode.charAt(0);
	return (
		Object.entries(SK_REGIONS).find(([, region]) => region.districtDigit === digit)?.[0] ?? null
	);
}

/**
 * The regions whose registers the market reads (docs/adr/0002-multi-country.md, "Slovakia"): the
 * Banská Bystrica region (BBSK, CC BY) and the Trnava region (TTSK, CC BY 4.0). The six others
 * publish no open list yet (docs/data-requests/sk-regions.md): a search there says the region is
 * not covered yet.
 */
export const SK_COVERED_REGIONS: readonly string[] = ["SK032", "SK021"];

/**
 * The region of each of the market's layers, by registry id: a search for a kind of care is
 * covered where these layers are, never where a facility happens to be placed (the regional gap,
 * `apps/web/src/lib/regional-gap.ts`).
 */
export const SK_LIST_REGIONS: Readonly<Record<string, string>> = {
	"sk-bbsk-zariadenia": "SK032",
	"sk-bbsk-lekarne": "SK032",
	"sk-ttsk-zariadenia": "SK021",
	"sk-ttsk-lekarne": "SK021",
};
