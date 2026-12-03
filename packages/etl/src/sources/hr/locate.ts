/**
 * Places a practice of the insurer's lists with the locator (`./places.ts`): its town,
 * municipality or city district, from the name the list gives (`Grad/ općina/ gradska četvrt
 * Grada Zagreba`) among the counties of the insurer's regional office, and its point, from its
 * settlement (`Naselje`). No geocoder is called: the lists give no coordinates and no postcode;
 * a practice is placed at its settlement, else at its municipality's seat, never at its building.
 *
 * A Zagreb practice whose list writes only the city ("Zagreb", "Grad Zagreb": the pharmacies,
 * the hospitals, the outpatient care) is put in the city district of its street and house
 * number, by the register's addresses (`./streets.ts`), at the district's point; when the
 * district cannot be told, in the City of Zagreb as a whole, never in a district picked by
 * default. Pure functions, no I/O.
 */
import type { HrLabelContext } from "./labels";
import { caseLabel, foldLabel, foldWord, houseNumber } from "./names";
import type { HrLocator, HrLocatorCommune, HrLocatorSettlement } from "./places";
import { HrStreetIndex, splitStreetLine, ZAGREB_COUNTY } from "./streets";

/** How a practice was placed, best first. */
export type HrPlacedBy =
	/** Its settlement, in its town or municipality. */
	| "settlement"
	/** Zagreb's district of its street and house number (the list names only the city). */
	| "street"
	/** Its town or municipality by name, at its seat (the settlement is unknown). */
	| "commune"
	/** Its settlement by name in its county, the municipality's name being unknown. */
	| "countySettlement"
	/** The post office's settlement, the town's name being unknown to the places. */
	| "postcode"
	/** The City of Zagreb as a whole: the district of its address cannot be told. */
	| "city";

/** The names a list gives the City of Zagreb as a whole, folded. */
const WHOLE_CITY = new Set(["zagreb", "grad zagreb"]);

export type HrLocation = {
	/** The commune's GeoNames code: the practice's place; null for the county as a whole. */
	commune: string | null;
	/** The county's official code (`21`: the City of Zagreb). */
	county: string;
	longitude: number;
	latitude: number;
	by: HrPlacedBy;
	/** The settlement as written (`Veliki Zdenci`), the address's town line. */
	settlement: string | null;
	/** Its post office, when the settlement has exactly one. */
	postcode: string | null;
	/** True when the practice is put in another town than the one its list names (its street's). */
	moved?: boolean;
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
	/** Zagreb's streets and districts, when the places were read with them. */
	private readonly streets: HrStreetIndex | null;
	/** The places abbreviations were expanded to (`expandPlace`), by abbreviation. */
	private readonly expanded = new Map<string, string | null>();

	constructor(readonly locator: HrLocator) {
		this.streets = locator.streets ? new HrStreetIndex(locator.streets) : null;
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
	 * Locates one practice: in Zagreb's district of its street when the list names only the City
	 * of Zagreb (`inZagreb`); else its commune by the list's name in the office's counties; then its
	 * settlement by name in that commune (else in its county, nearest the commune's seat); else the
	 * commune's seat. Without a commune of that name, the settlement by name in the counties gives
	 * the commune. Null when neither name is known. A postcode the row gives (a hospital's, which
	 * names no office) picks, among settlements of one name, those it serves.
	 *
	 * A practice of the Zagreb office put outside the city is in Zagreb when the list wrote a word
	 * of its street as its town (`Avenija Dubrava 49, 10342 Dubrava`): the town's name is in the
	 * street's, the street is Zagreb's word for word (`Dubrava` in the register), and none of the
	 * streets the register knows in the town the list names is it.
	 */
	locate(row: {
		office: string;
		settlement: string | null;
		municipality: string | null;
		postcode?: string | null;
		/** The street and number apart (`street`, `number`), or in one line (`line`). */
		street?: string | null;
		number?: string | null;
		line?: string | null;
	}): HrLocation | null {
		const counties = countiesOfOffice(row.office);
		const address = row.line
			? splitStreetLine(row.line)
			: { street: row.street ?? null, number: row.number ?? null };
		const coversZagreb = !counties || counties.includes(ZAGREB_COUNTY);
		if (coversZagreb && this.namesWholeCity(row)) {
			return this.inZagreb(address.street, address.number, row.settlement);
		}
		const location = this.locateByName(row, counties);
		const town = row.settlement ? foldLabel(row.settlement) : "";
		if (
			location &&
			counties?.includes(ZAGREB_COUNTY) &&
			location.county !== ZAGREB_COUNTY &&
			town &&
			` ${foldLabel(address.street ?? "")} `.includes(` ${town} `) &&
			this.streets?.lacksStreet(row.settlement, address.street)
		) {
			const found = this.streets.district(address.street, address.number);
			const district = found?.exact ? this.atDistrict(found.code) : null;
			if (district) return { ...district, moved: true };
		}
		return location;
	}

	/** True when the list names the City of Zagreb as a whole, not one of its districts. */
	private namesWholeCity(row: { settlement: string | null; municipality: string | null }) {
		const settlement = row.settlement ? foldLabel(row.settlement) : "";
		const municipality = row.municipality ? foldLabel(row.municipality) : "";
		return municipality ? WHOLE_CITY.has(municipality) : WHOLE_CITY.has(settlement);
	}

	/**
	 * A practice of the City of Zagreb, from its street and house number: at the point of the
	 * district they are in; else in the city as a whole (its county), at the city's point.
	 */
	inZagreb(
		street: string | null,
		number: string | null,
		settlement: string | null = null,
	): HrLocation {
		const found = this.streets?.district(street, number, settlement);
		const district = found ? this.atDistrict(found.code) : null;
		if (district) return district;
		const city =
			[...(this.settlementsByName.get("zagreb") ?? [])]
				.filter((settlement) => settlement.county === ZAGREB_COUNTY)
				.sort((a, b) => b.population - a.population)[0] ?? null;
		const seat = city ?? this.locator.communes.find((item) => item.county === ZAGREB_COUNTY);
		return {
			commune: null,
			county: ZAGREB_COUNTY,
			longitude: seat?.longitude ?? 15.97798,
			latitude: seat?.latitude ?? 45.81444,
			by: "city",
			settlement: "Zagreb",
			postcode: null,
		};
	}

	/** A Zagreb district's point, the address's town line being the city's name. */
	private atDistrict(code: string): HrLocation | null {
		const commune = this.communes.get(code);
		if (!commune) return null;
		return {
			commune: commune.code,
			county: commune.county,
			longitude: commune.longitude,
			latitude: commune.latitude,
			by: "street",
			settlement: "Zagreb",
			postcode: null,
		};
	}

	/** `locate` by the names of the settlement and municipality alone. */
	private locateByName(
		row: {
			settlement: string | null;
			municipality: string | null;
			postcode?: string | null;
		},
		counties: readonly string[] | null,
	): HrLocation | null {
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
					county: commune.county,
					longitude: settlement.longitude,
					latitude: settlement.latitude,
					by: "settlement",
					settlement: settlement.name,
					postcode: postcodeOf(settlement),
				};
			}
			return {
				commune: commune.code,
				county: commune.county,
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
				county: settlement.county,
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
	 * not (`Sl. Brod`, `V.Gorica`): the most populous settlement the post office serves, in its
	 * commune. A post office of the City of Zagreb's (`10000`) serves several districts: the
	 * practice is in the city as a whole. Null for a postcode no settlement has.
	 */
	locateByPostcode(postcode: string | null | undefined): HrLocation | null {
		if (!postcode) return null;
		const served = this.settlementsByPostcode.get(postcode) ?? [];
		if (served.some((settlement) => settlement.county === ZAGREB_COUNTY)) {
			return { ...this.inZagreb(null, null), postcode };
		}
		const settlement = [...served].sort(
			(a, b) =>
				Number(Boolean(b.commune)) - Number(Boolean(a.commune)) || b.population - a.population,
		)[0];
		if (!settlement) return null;
		// A settlement without a commune of its own: the nearest one of its county.
		const commune =
			settlement.commune ??
			this.locator.communes
				.filter((candidate) => candidate.county === settlement.county)
				.sort((a, b) => squared(a, settlement) - squared(b, settlement))[0]?.code;
		if (!commune) return null;
		return {
			commune,
			county: settlement.county,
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
	 * A place a list abbreviates (`D.Miholjac`, `Sl.Brod`, `sv. Nedelja`), as the places write it
	 * (`Donji Miholjac`): the one name of a settlement or commune whose first word starts with the
	 * abbreviation and whose other words are the rest; null when no name, or several, fit.
	 */
	expandPlace(abbreviated: string): string | null {
		const match = /^(\p{L}{1,4})\.\s?(\p{L}.*)$/u.exec(abbreviated.trim());
		if (!match?.[1] || !match[2]) return null;
		const key = `${foldWord(match[1])}|${foldLabel(match[2])}`;
		const known = this.expanded.get(key);
		if (known !== undefined) return known;
		const head = foldWord(match[1]);
		const rest = foldLabel(match[2]);
		const fits = (items: Iterable<{ name: string }[]>) => {
			const found = new Set<string>();
			for (const { name } of [...items].flat()) {
				const [first = "", ...others] = foldLabel(name).split(" ");
				if (others.join(" ") === rest && first.length > head.length && first.startsWith(head)) {
					found.add(name);
				}
			}
			return found;
		};
		// A town or municipality first (`V.Gorica`: Velika Gorica, not the village of Vrhovačka
		// Gorica), else any settlement.
		const communes = fits(this.communesByName.values());
		const found = communes.size > 0 ? communes : fits(this.settlementsByName.values());
		const full = found.size === 1 ? ([...found][0] ?? null) : null;
		this.expanded.set(key, full);
		return full;
	}

	/** What the institutions' and practices' names are written with (`./labels.ts`). */
	get labels(): HrLabelContext {
		return { proper: this.proper, expandPlace: (text) => this.expandPlace(text) };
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
