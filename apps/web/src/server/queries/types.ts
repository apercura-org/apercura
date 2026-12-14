/**
 * Shapes of the read-model payloads (`directory.practitioner_pages.payload`,
 * `directory.landing_pages.payload`), as written by the SQL functions in
 * `packages/db/drizzle/0003_directory_functions.sql` and later migrations.
 */

export type SitePayload = {
	id: number;
	kind: string;
	name: string | null;
	addressLine: string | null;
	addressComplement: string | null;
	postcode: string | null;
	placeId: number | null;
	placeName: string | null;
	placeSlug: string | null;
	departmentCode: string | null;
	latitude: number | null;
	longitude: number | null;
	geoPrecision: string | null;
	phone: string | null;
	/** `direct`, or `switchboard` for a number shared by many practitioners. */
	phoneKind: string | null;
	/**
	 * France (migration 0045, #290): `ameli` when `phone` is not the registry's (it publishes none
	 * for the site) but the one the Ameli directory gives for this practitioner at this address.
	 * Absent for a registry phone.
	 */
	phoneSource?: "ameli";
	finessEt: string | null;
	establishmentName: string | null;
	establishmentSlug: string | null;
	/**
	 * The town the address writes, which is often not the municipality the place of care is listed
	 * in (`placeName`): a Slovenian post office (`Škofja vas`, 0033), a Croatian settlement (0041),
	 * a Dutch woonplaats (0042), a Norwegian, Swedish or Finnish post town (`Kirkenes`, `Visby`,
	 * `Ivalo`, 0049, only where it is not the municipality's name). Carried only by the markets
	 * `directory.writes_own_town` lists.
	 */
	locality?: string | null;
};

export type ActivityPayload = {
	id: number;
	/**
	 * `ans` (registry) or `owner` (added by the practitioner), or another market's source; in
	 * France, `ameli` for the practice address the Assurance Maladie's directory gives a
	 * practitioner the registry places nowhere (#370). Absent before migration 0009.
	 */
	source?: string;
	practiceKind: string;
	modeCode: string | null;
	roleCode: string | null;
	sectorCode: string | null;
	isPrimary: boolean;
	site: SitePayload | null;
};

export type QualificationPayload = {
	source: string;
	typeCode: string;
	code: string;
	label: string | null;
};

export type AmeliPayload = {
	/** `0` not contracted, `1`, `2` sector 1 with permanent extra fees, `3` sector 2. */
	billingSector: string | null;
	optam: string | null;
	carteVitale: boolean | null;
	apcv: boolean | null;
};

/** Owner content, present once the page is published; hidden fields are already null. */
export type ProfilePayload = {
	photoKey: string | null;
	headline: string | null;
	bio: string | null;
	languages: string[];
	billingSector: string | null;
	optam: string | null;
	carteVitale: boolean | null;
	fees: {
		items: { label: string; amount: number; maxAmount?: number | null }[];
		note?: string | null;
	} | null;
	paymentMethods: string[];
	accessibility: {
		stepFree: boolean | null;
		lift: boolean | null;
		parking: boolean | null;
		notes: string | null;
	} | null;
	website: string | null;
	showPhone: boolean;
	expertises: string[];
};

export type PractitionerPayload = {
	id: number;
	country: string;
	idScheme: string;
	nationalId: string;
	slug: string;
	civilityCode: string | null;
	titleCode: string | null;
	firstName: string;
	lastName: string;
	professionCode: string;
	primarySpecialtyCode: string | null;
	listingSlug: string | null;
	primaryPlaceId: number | null;
	claimStatus: string;
	/** A removal request is being checked: the page shows nothing but that. */
	withheld?: boolean;
	qualifications: QualificationPayload[];
	activities: ActivityPayload[];
	ameli: AmeliPayload | null;
	profile: ProfilePayload | null;
};

export type LandingPayload = {
	listingSlug: string;
	placeId: number | null;
	practitionerCount: number;
	onlineBookingCount: number;
	billingSectors: Record<string, number>;
	/** Added by migration 0006; absent on rows written before it. */
	carteVitale?: { yes: number; no: number; unknown: number };
};

/** A place as the pages link to it. */
export type PlaceRef = {
	id: number;
	kind: "region" | "department" | "commune" | "arrondissement";
	code: string;
	name: string;
	slug: string;
	departmentCode: string | null;
	/**
	 * The code of its region (a French region, a Swiss canton, a German Land), where the query
	 * reads it (a department's, by `resolvePlace`): the area of its official duty channels.
	 */
	regionCode?: string | null;
};

/** A practitioner as listed in a table or linked from another page. */
export type PractitionerLink = {
	id: number;
	slug: string;
	titleCode: string | null;
	civilityCode: string | null;
	firstName: string;
	lastName: string;
	listingSlug: string | null;
};
