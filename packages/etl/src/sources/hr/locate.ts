/**
 * Places a practice of the insurer's lists with the locator (`./places.ts`): its town,
 * municipality or city district, from the name the list gives (`Grad/ općina/ gradska četvrt
 * Grada Zagreba`) among the counties of the insurer's regional office, and its point, from its
 * settlement (`Naselje`). No geocoder is called: the lists give no coordinates and no postcode;
 * a practice is placed at its settlement, else at its municipality's seat, never at its building.
 * Pure functions, no I/O.
 */
import { caseLabel, foldLabel, foldWord, houseNumber } from "./names";
import type { HrLocator, HrLocatorCommune, HrLocatorSettlement } from "./places";

/** How a practice was placed, best first. */
export type HrPlacedBy =
	/** Its settlement, in its town or municipality. */
	| "settlement"
	/** Its town or municipality by name, at its seat (the settlement is unknown). */
	| "commune"
	/** Its settlement by name in its county, the municipality's name being unknown. */
	| "countySettlement"
	/** The post office's settlement, the town's name being unknown to the places. */
	| "postcode";

export type HrLocation = {
	/** The commune's GeoNames code: the practice's place. */
	commune: string;
	longitude: number;
	latitude: number;
	by: HrPlacedBy;
	/** The settlement as written (`Veliki Zdenci`), the address's town line. */
	settlement: string | null;
	/** Its post office, when the settlement has exactly one. */
	postcode: string | null;
};

/**
 * The counties of each regional office of the insurer (`PU Bjelovar`), by official code. The
 * Zagreb office serves the City of Zagreb and Zagreb County.
 */
export const OFFICE_COUNTIES: Readonly<Record<string, readonly string[]>> = {
	zagreb: ["21", "1"],
	krapina: ["2"],
	sisak: ["3"],
	karlovac: ["4"],
	varazdin: ["5"],
	koprivnica: ["6"],
	bjelovar: ["7"],
	rijeka: ["8"],
	gospic: ["9"],
	virovitica: ["10"],
	pozega: ["11"],
	"slavonski brod": ["12"],
	zadar: ["13"],
	osijek: ["14"],
	sibenik: ["15"],
	vinkovci: ["16"],
	split: ["17"],
	pazin: ["18"],
	dubrovnik: ["19"],
	cakovec: ["20"],
};

/** The counties of a regional office (`PU Slavonski Brod`), or null when the office is unknown. */
export function countiesOfOffice(office: string): readonly string[] | null {
	const key = foldLabel(office).replace(/^pu /, "");
	return OFFICE_COUNTIES[key] ?? null;
}

const squared = (
	a: { longitude: number; latitude: number },
	b: { longitude: number; latitude: number },
) => {
	const dx = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
	const dy = a.latitude - b.latitude;
	return dx * dx + dy * dy;
};

/** About 17 km, squared in degrees of latitude: a settlement of another commune near the seat. */
const NEARBY = 0.15 * 0.15;

/** The locator, indexed for the run: communes and settlements by folded name. */
export class HrLocatorIndex {
	private readonly communesByName = new Map<string, HrLocatorCommune[]>();
	private readonly settlementsByName = new Map<string, HrLocatorSettlement[]>();
	private readonly settlementsByPostcode = new Map<string, HrLocatorSettlement[]>();
	private readonly communes = new Map<string, HrLocatorCommune>();
	/** Folded words of the places' names, and their spelling (`zdenci` → `Zdenci`). */
	readonly proper = new Map<string, string | null>();

	constructor(readonly locator: HrLocator) {
		for (const commune of locator.communes) {
			this.communes.set(commune.code, commune);
			const key = foldLabel(commune.name);
			this.communesByName.set(key, [...(this.communesByName.get(key) ?? []), commune]);
			this.learn(commune.name);
		}
		for (const settlement of locator.settlements) {
			const key = foldLabel(settlement.name);
			this.settlementsByName.set(key, [...(this.settlementsByName.get(key) ?? []), settlement]);
			for (const postcode of settlement.postcodes) {
				this.settlementsByPostcode.set(postcode, [
					...(this.settlementsByPostcode.get(postcode) ?? []),
					settlement,
				]);
			}
			this.learn(settlement.name);
		}
	}

	/** Remembers the capitalised words of a name as proper names. */
	learn(name: string) {
		for (const word of name.split(/[\s,]+/)) {
			const bare = word.replace(/[.()]+/g, "");
			if (!bare || bare[0] !== bare[0]?.toLocaleUpperCase("hr") || /^\d/.test(bare)) continue;
			const key = foldWord(bare);
			const known = this.proper.get(key);
			if (known === undefined) this.proper.set(key, bare);
			else if (known !== null && known !== bare) this.proper.set(key, null);
		}
	}

	/** A commune by its code. */
	commune(code: string): HrLocatorCommune | undefined {
		return this.communes.get(code);
	}

	/**
	 * Locates one practice: its commune by the list's name in the office's counties; then its
	 * settlement by name in that commune (else in its county, nearest the commune's seat); else the
	 * commune's seat. Without a commune of that name, the settlement by name in the counties gives
	 * the commune. Null when neither name is known. A postcode the row gives (a hospital's, which
	 * names no office) picks, among settlements of one name, those it serves.
	 */
	locate(row: {
		office: string;
		settlement: string | null;
		municipality: string | null;
		postcode?: string | null;
	}): HrLocation | null {
		const counties = countiesOfOffice(row.office);
		const inCounties = <T extends { county: string }>(items: readonly T[]) =>
			counties ? items.filter((item) => counties.includes(item.county)) : [...items];
		const settlementKey = row.settlement ? foldLabel(row.settlement) : "";
		const municipalityKey = row.municipality ? foldLabel(row.municipality) : "";
		const named = settlementKey ? inCounties(this.settlementsByName.get(settlementKey) ?? []) : [];
		const postcode = row.postcode ?? "";
		const served = postcode ? named.filter((item) => item.postcodes.includes(postcode)) : [];
		const settlements = served.length > 0 ? served : named;
		const commune = municipalityKey
			? this.pickCommune(inCounties(this.communesByName.get(municipalityKey) ?? []), settlements)
			: undefined;
		const written = (settlement: HrLocatorSettlement | undefined) =>
			settlement?.name ?? (row.settlement ? this.caseText(row.settlement) : null);
		const postcodeOf = (settlement: HrLocatorSettlement | undefined) =>
			settlement?.postcodes.length === 1 ? (settlement.postcodes[0] ?? null) : null;

		if (commune) {
			const own = settlements.filter((settlement) => settlement.commune === commune.code);
			const nearby = settlements
				.filter(
					(settlement) =>
						settlement.county === commune.county && squared(settlement, commune) <= NEARBY,
				)
				.sort((a, b) => squared(a, commune) - squared(b, commune));
			const settlement = own.sort((a, b) => b.population - a.population)[0] ?? nearby[0];
			if (settlement) {
				return {
					commune: commune.code,
					longitude: settlement.longitude,
					latitude: settlement.latitude,
					by: "settlement",
					settlement: settlement.name,
					postcode: postcodeOf(settlement),
				};
			}
			return {
				commune: commune.code,
				longitude: commune.longitude,
				latitude: commune.latitude,
				by: "commune",
				settlement: written(undefined),
				postcode: null,
			};
		}
		const settlement = settlements
			.filter((candidate) => candidate.commune)
			.sort((a, b) => b.population - a.population)[0];
		if (settlement?.commune) {
			return {
				commune: settlement.commune,
				longitude: settlement.longitude,
				latitude: settlement.latitude,
				by: "countySettlement",
				settlement: settlement.name,
				postcode: postcodeOf(settlement),
			};
		}
		return null;
	}

	/**
	 * Locates a place by its postcode alone, when its list writes the town in a way the places do
	 * not (`Sl. Brod`, `V.Gorica`, `Grad Zagreb`): the most populous settlement the post office
	 * serves, in its commune. Null for a postcode no settlement has.
	 */
	locateByPostcode(postcode: string | null | undefined): HrLocation | null {
		if (!postcode) return null;
		const settlement = [...(this.settlementsByPostcode.get(postcode) ?? [])].sort(
			(a, b) =>
				Number(Boolean(b.commune)) - Number(Boolean(a.commune)) || b.population - a.population,
		)[0];
		if (!settlement) return null;
		// A settlement without a commune of its own (a city of districts): the nearest one of its county.
		const commune =
			settlement.commune ??
			this.locator.communes
				.filter((candidate) => candidate.county === settlement.county)
				.sort((a, b) => squared(a, settlement) - squared(b, settlement))[0]?.code;
		if (!commune) return null;
		return {
			commune,
			longitude: settlement.longitude,
			latitude: settlement.latitude,
			by: "postcode",
			settlement: settlement.name,
			postcode,
		};
	}

	/** Of several communes of one name, the one holding a settlement of the practice's name. */
	private pickCommune(
		communes: readonly HrLocatorCommune[],
		settlements: readonly HrLocatorSettlement[],
	): HrLocatorCommune | undefined {
		if (communes.length <= 1) return communes[0];
		return (
			communes.find((commune) =>
				settlements.some((settlement) => settlement.commune === commune.code),
			) ?? communes[0]
		);
	}

	/** A text in capitals written with the places' proper names (`caseLabel`). */
	caseText(value: string | null): string | null {
		return value ? caseLabel(value, this.proper) : null;
	}

	/**
	 * A town's or municipality's name as the places write it (`GRUBIŠNO POLJE` → `Grubišno
	 * Polje`), else the text written with the places' proper names.
	 */
	placeName(value: string | null): string | null {
		if (!value) return null;
		const key = foldLabel(value);
		return (
			this.communesByName.get(key)?.[0]?.name ??
			this.settlementsByName.get(key)?.[0]?.name ??
			this.caseText(value)
		);
	}

	/** A street and its number as an address line (`Antuna Mihanovića 8`), or null without a street. */
	streetLine(street: string | null, number: string | null): string | null {
		const name = street ? this.caseText(street) : null;
		if (!name) return null;
		const house = houseNumber(number);
		return house ? `${name} ${house}` : name;
	}
}
