/**
 * How to find a pharmacy on duty in each market where Apercura does not read the rota: the
 * official channels (a phone line, a website, an app, the town hall, the police station at
 * night), the pharmacies an authority designates for duty, the rules of the night and the
 * emergency numbers, per market and, where they differ, per area (a French département, a German
 * Land, an Italian province, a Swiss canton…).
 *
 * Every entry is a fact an official page states (a ministry, a health agency, a pharmacists'
 * chamber, a law), with that page and the day it was checked: the pages print it beside the
 * channel, so a reader can check it. A fact no official page states is left out, and an area
 * without a verified channel of its own says so and falls back to the market's channels: never
 * an invented coverage. A private paid directory is never a channel.
 *
 * The texts (labels, details, prices) live in the catalogs, under `DutyMarkets.<CC>` (the
 * market's own texts) and `DutyInfo` (the texts every market shares): the registry holds only
 * keys, numbers, addresses and links. A price is only the one the official page states.
 */

/** The day the registry's facts were last checked on their official pages (ISO date). */
export const DUTY_CHANNELS_CHECKED = "2026-12-13";

/** An official page that states a fact, and the day it was read. */
export type DutySource = {
	url: string;
	/** Who publishes the page, as it names itself ("Agence régionale de santé Île-de-France"). */
	publisher: string;
	/** ISO date the page was read. */
	checked: string;
};

/**
 * What a channel is: a phone line or a text message number, a website, an app, the town hall
 * (France's mairie), the police station at night, or the notice every pharmacy posts.
 */
export type DutyChannelKind = "phone" | "sms" | "web" | "app" | "mairie" | "police" | "notice";

/** An official way to learn which pharmacy is on duty. */
export type DutyChannel = {
	/** Unique in the registry (`fr-3237`): tests and React keys. */
	id: string;
	kind: DutyChannelKind;
	/**
	 * Its texts in the market's catalog, `DutyMarkets.<CC>.channels.<key>`: `label`, and `detail`,
	 * `price` (only a price the official page states) and `coverage` when it has them. Several
	 * channels may share a key and differ by `name` (a Spanish province's college).
	 */
	key: string;
	/** A proper name the label takes (`{name}`): the body that runs the channel. */
	name?: string;
	/** The number as the source writes it ("22 8 33", "0 825 74 20 30"). */
	number?: string;
	/** What a `tel:` or `sms:` link dials, when the number is dialled as it is. */
	dial?: string;
	/** The channel's website, or the page listing the pharmacies on duty. */
	url?: string;
	/** The website in each of the market's languages (Belgium's pharmacie.be and apotheek.be). */
	urlByLanguage?: Readonly<Record<string, string>>;
	/**
	 * Its coverage is not verified area by area (France's 3237): the page then tells the reader to
	 * check it (`coverage`), unless the area's own entry confirms it.
	 */
	checkCoverage?: boolean;
	sources: readonly DutySource[];
};

/** A rule of the night, Sundays or public holidays (a fee, a hatch, the police station first). */
export type DutyNote = {
	/** Its text: `DutyMarkets.<CC>.notes.<key>`. */
	key: string;
	sources: readonly DutySource[];
};

/** The kinds of emergency numbers, labelled by `DutyInfo.emergency.<label>`. */
export const EMERGENCY_LABELS = [
	"emergency",
	"medical",
	"police",
	"fire",
	"deaf",
	"outOfHours",
	"advice",
	"poison",
] as const;
export type EmergencyLabel = (typeof EMERGENCY_LABELS)[number];

/** A number to call. */
export type EmergencyNumber = {
	number: string;
	/** What a `tel:` link dials; none for a number reached otherwise (France's 114: app, SMS). */
	dial?: string;
	label: EmergencyLabel;
	/** A market's own words on it (`DutyMarkets.<CC>.emergency.<detail>`), when it has some. */
	detail?: string;
	sources: readonly DutySource[];
};

/** A pharmacy an authority designates for duty (Denmark's vagtapoteker, Geneva's pharma24). */
export type DesignatedPharmacy = {
	name: string;
	town: string;
	address?: string;
	/** E.164. */
	phone?: string;
	/** Its hours: `DutyMarkets.<CC>.designated.<hours>` (Denmark's lists A, B, C). */
	hours?: string;
	sources: readonly DutySource[];
};

/** Where an area entry applies: places of the market by their department or region code. */
export type DutyAreaMatch = {
	/** Department codes (a French département, a Spanish or Italian province, a Danish region). */
	departments?: readonly string[];
	/** Region codes (an Italian region, a Swiss canton). */
	regions?: readonly string[];
	/** Prefixes of the department code (a German Land: the Kreis code's first two digits). */
	prefixes?: readonly string[];
};

/** What an area adds to, or changes in, its market's channels. */
export type DutyArea = DutyAreaMatch & {
	/** Unique in the market. */
	id: string;
	channels?: readonly DutyChannel[];
	/** Market channels that do not serve the area (3237 in Île-de-France). */
	replaces?: readonly string[];
	/** Market channels the area's official page confirms (3237 in the Rhône). */
	confirms?: readonly string[];
	notes?: readonly DutyNote[];
	designated?: readonly DesignatedPharmacy[];
	emergency?: readonly EmergencyNumber[];
};

/** A market's facts: how duty works there, and who to ask. */
export type DutyMarketInfo = {
	/** ISO 3166-1 alpha-2. */
	country: string;
	/** How duty works: `DutyMarkets.<CC>.system`, and the pages that state it. */
	systemSources: readonly DutySource[];
	/** The channels of the whole market. */
	channels: readonly DutyChannel[];
	areas: readonly DutyArea[];
	notes: readonly DutyNote[];
	designated?: readonly DesignatedPharmacy[];
	emergency: readonly EmergencyNumber[];
};

/** A place's area: its department's code and its region's (null where it has none). */
export type DutyAreaScope = {
	departmentCode: string | null;
	regionCode: string | null;
};

/** Whether an area entry applies to the place. */
export function areaMatches(area: DutyAreaMatch, scope: DutyAreaScope): boolean {
	const { departmentCode, regionCode } = scope;
	if (departmentCode !== null && area.departments?.includes(departmentCode)) return true;
	if (regionCode !== null && area.regions?.includes(regionCode)) return true;
	if (departmentCode !== null && area.prefixes?.some((prefix) => departmentCode.startsWith(prefix)))
		return true;
	return false;
}

/** A channel as a page prints it, with whether its coverage is left for the reader to check. */
export type ResolvedChannel = DutyChannel & { unconfirmed: boolean };

/** What a page of a place (or of the whole market, `scope` null) prints from the registry. */
export type DutyGuide = {
	info: DutyMarketInfo;
	/** The channels that serve the place: the market's (less those its area replaces), its area's. */
	channels: ResolvedChannel[];
	/** Whether an area entry gives the place channels, notes or pharmacies of its own. */
	hasAreaEntry: boolean;
	notes: DutyNote[];
	designated: DesignatedPharmacy[];
	emergency: EmergencyNumber[];
};

/**
 * The registry's facts for a place (`scope`), or for the market's own page (`scope` null: its
 * channels, notes and pharmacies, without any area's).
 */
export function dutyGuide(info: DutyMarketInfo, scope: DutyAreaScope | null): DutyGuide {
	const areas = scope ? info.areas.filter((area) => areaMatches(area, scope)) : [];
	const replaced = new Set(areas.flatMap((area) => area.replaces ?? []));
	const confirmed = new Set(areas.flatMap((area) => area.confirms ?? []));
	const own = (channel: DutyChannel): ResolvedChannel => ({ ...channel, unconfirmed: false });
	const channels: ResolvedChannel[] = [
		...areas.flatMap((area) => (area.channels ?? []).map(own)),
		...info.channels
			.filter((channel) => !replaced.has(channel.id))
			.map((channel) => ({
				...channel,
				unconfirmed: Boolean(channel.checkCoverage) && !confirmed.has(channel.id),
			})),
	];
	const designated = [
		...areas.flatMap((area) => area.designated ?? []),
		...(info.designated ?? []),
	];
	const emergencyNumbers = new Set<string>();
	const emergency = [...info.emergency, ...areas.flatMap((area) => area.emergency ?? [])].filter(
		(entry) => {
			if (emergencyNumbers.has(entry.number)) return false;
			emergencyNumbers.add(entry.number);
			return true;
		},
	);
	return {
		info,
		channels,
		hasAreaEntry: areas.some(
			(area) =>
				(area.channels?.length ?? 0) > 0 ||
				(area.notes?.length ?? 0) > 0 ||
				(area.designated?.length ?? 0) > 0 ||
				(area.confirms?.length ?? 0) > 0,
		),
		notes: [...info.notes, ...areas.flatMap((area) => area.notes ?? [])],
		designated,
		emergency,
	};
}

/** Every channel of a market, its areas' included. */
export function allChannels(info: DutyMarketInfo): DutyChannel[] {
	return [...info.channels, ...info.areas.flatMap((area) => area.channels ?? [])];
}

/** Every source a market's entries cite. */
export function allSources(info: DutyMarketInfo): DutySource[] {
	const designated = [...(info.designated ?? []), ...info.areas.flatMap((a) => a.designated ?? [])];
	return [
		...info.systemSources,
		...allChannels(info).flatMap((channel) => channel.sources),
		...[...info.notes, ...info.areas.flatMap((area) => area.notes ?? [])].flatMap(
			(note) => note.sources,
		),
		...designated.flatMap((pharmacy) => pharmacy.sources),
		...[...info.emergency, ...info.areas.flatMap((area) => area.emergency ?? [])].flatMap(
			(entry) => entry.sources,
		),
	];
}

/**
 * The latest day a market's facts were checked (ISO date): what its pages' `lastmod` reads, with
 * its pharmacies' last change.
 */
export function dutyInfoChecked(info: DutyMarketInfo): string {
	// ISO dates: the latest sorts last.
	return (
		allSources(info)
			.map((source) => source.checked)
			.sort()
			.at(-1) ?? ""
	);
}

/** A source checked on the registry's day. */
export function source(url: string, publisher: string): DutySource {
	return { url, publisher, checked: DUTY_CHANNELS_CHECKED };
}
