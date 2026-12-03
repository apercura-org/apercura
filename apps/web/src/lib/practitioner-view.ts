import {
	formatPhoneAt,
	formatPhoneBe,
	formatPhoneCh,
	formatPhoneCy,
	formatPhoneCz,
	formatPhoneDe,
	formatPhoneEe,
	formatPhoneEs,
	formatPhoneFi,
	formatPhoneFr,
	formatPhoneGb,
	formatPhoneIe,
	formatPhoneIs,
	formatPhoneIt,
	formatPhoneLt,
	formatPhoneLv,
	formatPhoneMt,
	formatPhoneNl,
	formatPhoneNo,
	formatPhonePl,
	formatPhoneSe,
	formatPhoneSi,
	formatPhoneSk,
	formatStreetText,
	publicActivities,
	withoutTrunkZero,
} from "@apercura/core";
import type { ActivityPayload, PractitionerPayload, SitePayload } from "~/server/queries/types";

export type SiteView = {
	activityId: number;
	practiceKind: string;
	modeCode: string | null;
	roleCode: string | null;
	isPrimary: boolean;
	/**
	 * Where the place comes from (`ActivityPayload.source`): in France, `ameli` for a practice
	 * address the Assurance Maladie's directory gives where the registry has none (#370).
	 */
	source?: string;
	site: SitePayload;
	/** Name printed on the card: the registry name, else the establishment's. */
	name: string | null;
	addressLines: string[];
	/** Only when the place is located at the address or the street, never a commune centroid. */
	coordinates: { lat: number; lon: number } | null;
	phone: { e164: string; display: string; switchboard: boolean } | null;
	establishment: { name: string; slug: string } | null;
};

/**
 * A registry label as printed: acronyms in capitals, elided apostrophes
 * restored. Idempotent, so labels stored by earlier imports read the same.
 */
export function label(value: string | null | undefined): string | null {
	return value ? formatStreetText(value) || null : null;
}

/**
 * A phone number of any market as written there (`04 72 00 00 00`, `01 7673315`,
 * `020 7946 0000`, `326 357 125`, `910 000 001`, `06 12345678`, `030 45050`, `044 268 31 11`, `22 12 34 56`, `01 846 2115`,
 * `+370 5 212 3456`, `01 307 73 00`, `22 603000`, `67 123 456`, `534 3080`).
 */
export function formatPhone(stored: string): string {
	// A French number stored with the trunk 0 after its code (`+330472000000`, #209).
	const e164 = withoutTrunkZero(stored);
	if (e164.startsWith("+41")) return formatPhoneCh(e164);
	if (e164.startsWith("+372")) return formatPhoneEe(e164);
	if (e164.startsWith("+47")) return formatPhoneNo(e164);
	if (e164.startsWith("+357")) return formatPhoneCy(e164);
	if (e164.startsWith("+46")) return formatPhoneSe(e164);
	if (e164.startsWith("+43")) return formatPhoneAt(e164);
	if (e164.startsWith("+44")) return formatPhoneGb(e164);
	if (e164.startsWith("+353")) return formatPhoneIe(e164);
	if (e164.startsWith("+420")) return formatPhoneCz(e164);
	if (e164.startsWith("+370")) return formatPhoneLt(e164);
	if (e164.startsWith("+356")) return formatPhoneMt(e164);
	if (e164.startsWith("+31")) return formatPhoneNl(e164);
	if (e164.startsWith("+32")) return formatPhoneBe(e164);
	if (e164.startsWith("+34")) return formatPhoneEs(e164);
	if (e164.startsWith("+39")) return formatPhoneIt(e164);
	if (e164.startsWith("+49")) return formatPhoneDe(e164);
	if (e164.startsWith("+48")) return formatPhonePl(e164);
	if (e164.startsWith("+358")) return formatPhoneFi(e164);
	if (e164.startsWith("+386")) return formatPhoneSi(e164);
	if (e164.startsWith("+371")) return formatPhoneLv(e164);
	if (e164.startsWith("+421")) return formatPhoneSk(e164);
	if (e164.startsWith("+354")) return formatPhoneIs(e164);
	return formatPhoneFr(e164);
}

/**
 * A source text as printed for a market. French registry labels are restored
 * (`label`); Austrian, Czech and German lists publish their streets as written, and the UK's,
 * Spain's, Italy's and Switzerland's are cased by their imports, so they are only trimmed (`63A` stays `63A`).
 */
export function marketLabel(value: string | null | undefined, country = "FR"): string | null {
	if (country === "FR") return label(value);
	return value?.trim() || null;
}

/**
 * The town line of an address: postcode and place. A Vienna district prints as the city,
 * the way Austrian addresses are written (`1090 Wien`, the postcode names the district).
 */
function townLine(postcode: string | null, placeName: string | null, country: string): string {
	return [postcode, localityOf(placeName, country)].filter(Boolean).join(" ");
}

/** Markets whose addresses write the town before the postcode: the UK and Ireland (Eircode). */
const TOWN_FIRST: ReadonlySet<string> = new Set(["GB", "IE"]);

/** Markets whose town line writes the locality before the postcode, on one line: Malta (MaltaPost). */
const LOCALITY_FIRST: ReadonlySet<string> = new Set(["MT"]);

/**
 * The town part of a one-line address on a card: `69001 Lyon`, `1090 Wien`, `120 00 Praha 2`,
 * and in the UK, Ireland and Malta the
 * town before its postcode (`Stockton-on-Tees TS18 1ZA`, `Cork T12 X70A`, `Birżebbuġa BBG 2412`), and in Latvia too,
 * after a comma (`Sigulda, LV-2150`).
 */
export function cardTownLine(
	postcode: string | null,
	placeName: string | null,
	country = "FR",
): string {
	const locality = localityOf(placeName, country);
	// Latvia writes the postcode after the locality, a comma between (`Sigulda, LV-2150`).
	if (country === "LV") return [locality, postcode].filter(Boolean).join(", ");
	return (
		TOWN_FIRST.has(country) || LOCALITY_FIRST.has(country)
			? [locality, postcode]
			: [postcode, locality]
	)
		.filter(Boolean)
		.join(" ");
}

/**
 * Markets whose addresses write their own town (`sites.commune_label`, the page's `locality`), not
 * the municipality the place is listed in: Slovenia (the post office), Croatia (the settlement),
 * the Netherlands (the woonplaats the BAG gives), Norway, Sweden and Finland (the post town, the
 * post office), Denmark (the postal district), Iceland (the post town). The same list
 * as `directory.writes_own_town` (migrations 0049, 0050 and 0051), which gives the listings and the search
 * results their town (`directory.address_town`); an integration test keeps the two equal.
 */
export const OWN_TOWN_MARKETS: ReadonlySet<string> = new Set([
	"SI",
	"HR",
	"NL",
	"NO",
	"SE",
	"FI",
	"DK",
	"IS",
]);

/** The town a site's address writes in a market of `OWN_TOWN_MARKETS`, when its page carries it. */
export function ownTown(
	site: Pick<Partial<SitePayload>, "locality">,
	country: string,
): string | null {
	return OWN_TOWN_MARKETS.has(country) ? site.locality?.trim() || null : null;
}

/** The locality of an address as written in its market: a Vienna district is `Wien`. */
export function localityOf(placeName: string | null, country = "FR"): string | null {
	return country === "AT" && placeName?.startsWith("Wien-") ? "Wien" : placeName;
}

/**
 * Address lines of a site, street first, in the market's form: the town and the postcode on
 * lines of their own in the UK (Royal Mail) and Ireland (An Post: the Eircode last), together
 * elsewhere (`69001 Lyon`, `1090 Wien`), the locality first in Malta (`Birżebbuġa BBG 2412`).
 */
export function addressLines(
	site: Pick<SitePayload, "addressLine" | "addressComplement" | "postcode" | "placeName"> &
		Pick<Partial<SitePayload>, "locality">,
	country = "FR",
): string[] {
	if (TOWN_FIRST.has(country)) {
		return [
			marketLabel(site.addressLine, country),
			marketLabel(site.addressComplement, country),
			site.placeName,
			site.postcode,
		].filter((line): line is string => Boolean(line?.trim()));
	}
	if (country === "LV") {
		// A Latvian address: the street, then the locality the way it is written (`Ance, Ances pag.,
		// Ventspils nov.`, kept by the import) and the postcode (`LV-3612`).
		return [
			marketLabel(site.addressLine, country),
			[site.addressComplement ?? site.placeName, site.postcode].filter(Boolean).join(", "),
		].filter((line): line is string => Boolean(line?.trim()));
	}
	// The town the address writes where the market writes one (`OWN_TOWN_MARKETS`): a Slovenian
	// post office (`3211 Škofja vas`), a Croatian settlement (`Veliki Zdenci`), a Dutch
	// woonplaats (`3221 LM Hellevoetsluis`), a Norwegian, Swedish or Finnish post town (`9901
	// Kirkenes`, `621 45 Visby`, `99800 Ivalo`), not the municipality the place is listed in. The listings and the search
	// results read the same town (`directory.address_town`).
	const town = LOCALITY_FIRST.has(country)
		? cardTownLine(site.postcode, site.placeName, country)
		: townLine(site.postcode, ownTown(site, country) ?? site.placeName, country);
	return [
		marketLabel(site.addressLine, country),
		marketLabel(site.addressComplement, country),
		town,
	].filter((line): line is string => Boolean(line?.trim()));
}

function toView(activity: ActivityPayload & { site: SitePayload }, country: string): SiteView {
	const { site } = activity;
	const precise = site.geoPrecision === "address" || site.geoPrecision === "street";
	return {
		activityId: activity.id,
		practiceKind: activity.practiceKind,
		modeCode: activity.modeCode,
		roleCode: activity.roleCode,
		isPrimary: activity.isPrimary,
		...(activity.source ? { source: activity.source } : {}),
		site,
		name: marketLabel(site.name ?? site.establishmentName, country),
		addressLines: addressLines(site, country),
		coordinates:
			precise && site.latitude !== null && site.longitude !== null
				? { lat: Number(site.latitude), lon: Number(site.longitude) }
				: null,
		phone: site.phone
			? {
					e164: withoutTrunkZero(site.phone),
					display: formatPhone(site.phone),
					switchboard: site.phoneKind === "switchboard",
				}
			: null,
		establishment:
			site.establishmentSlug && (site.establishmentName ?? site.name)
				? { name: label(site.establishmentName ?? site.name) ?? "", slug: site.establishmentSlug }
				: null,
	};
}

/**
 * How many places of care a page shows in full, with their cards and in its structured data. The
 * others are summed up by region, each line linking to the listing they are in there: a
 * laboratory network's page listed some 830 collection points, 3.1 MB of HTML (#283).
 */
export const PLACES_SHOWN = 20;

/**
 * The places shown on a practitioner page: public activities at a place, one
 * card per place, primary activity first (the read model already orders them).
 */
export function siteViews(payload: PractitionerPayload): SiteView[] {
	const withSite = payload.activities.map((activity) => ({
		...activity,
		hasSite: activity.site !== null,
	}));
	const seen = new Set<number>();
	const views: SiteView[] = [];
	for (const activity of publicActivities(withSite)) {
		if (!activity.site || seen.has(activity.site.id)) continue;
		seen.add(activity.site.id);
		views.push(toView({ ...activity, site: activity.site }, payload.country));
	}
	return views;
}

/**
 * What a patient can do next from one place on its own, the one rule shared by the practitioner
 * page's next step (`actionPlan`) and a search or listing result (`ResultAction`): a locum is
 * not booked directly, a hospital place with an establishment page goes through it, and a
 * practice, health centre or hospital is called when it publishes a number. Any other kind
 * offers nothing but the practitioner's page.
 */
export type PlaceStep = "locum" | "establishment" | "call" | "no_phone" | "page";

export function placeStep(place: {
	practiceKind: string | null;
	hasPhone: boolean;
	hasEstablishment: boolean;
}): PlaceStep {
	const kind = place.practiceKind;
	if (kind === "locum") return "locum";
	if (kind === "hospital" && place.hasEstablishment) return "establishment";
	if (kind === "office" || kind === "health_center" || kind === "hospital") {
		return place.hasPhone ? "call" : "no_phone";
	}
	return "page";
}

export type ActionPlan =
	| {
			kind: "call";
			site: SiteView;
			phone: NonNullable<SiteView["phone"]>;
			/** The place called is not the first one shown: the step names it. */
			fallback: boolean;
	  }
	| {
			kind: "establishment";
			site: SiteView;
			establishment: NonNullable<SiteView["establishment"]>;
			/** The place is not the first one shown (the statement names its establishment). */
			fallback: boolean;
	  }
	| { kind: "locum"; site: SiteView }
	| { kind: "no_phone"; site: SiteView };

/**
 * What a patient can do next without online booking, across the places shown, each read by
 * `placeStep`:
 *
 * 1. The places are read in order (primary first); the first one that can act wins: a place to
 *    call, or a hospital place reached through its establishment. When it is not the first
 *    place, `fallback` is set so the step names the place the number belongs to.
 * 2. When none can act and one of the places is a locum activity, the practitioner is a locum
 *    there: not booked directly.
 * 3. Otherwise, no number is published: the step speaks of the first place.
 *
 * A locum first place therefore gives way to a later place that can be called. An open agenda
 * (read model `booking`) takes precedence on the page and keeps the call as a second way.
 */
export function actionPlan(sites: SiteView[]): ActionPlan | null {
	const first = sites[0];
	if (!first) return null;
	let locum: SiteView | null = null;
	for (const site of sites) {
		const step = placeStep({
			practiceKind: site.practiceKind,
			hasPhone: site.phone !== null,
			hasEstablishment: site.establishment !== null,
		});
		const fallback = site !== first;
		if (step === "establishment" && site.establishment) {
			return { kind: "establishment", site, establishment: site.establishment, fallback };
		}
		if (step === "call" && site.phone) return { kind: "call", site, phone: site.phone, fallback };
		if (step === "locum") locum ??= site;
	}
	if (locum) return { kind: "locum", site: locum };
	return { kind: "no_phone", site: first };
}
