/**
 * Projected coordinates to geographic ones on the GRS 80 ellipsoid (ETRS89, as good as WGS 84 at
 * a directory's scale). Transverse Mercator (UTM zones, Croatia's HTRS96/TM): the inverse of
 * Krüger's series to the third order in the third flattening (Karney 2011), accurate to well
 * under a metre inside a zone. Lambert azimuthal equal-area (ETRS89-LAEA, INSPIRE's downloads):
 * Snyder's inverse on the ellipsoid. Pure.
 */

const A = 6_378_137;
const F = 1 / 298.257222101;
const K0 = 0.9996;
const FALSE_EASTING = 500_000;

const n = F / (2 - F);
const n2 = n * n;
const n3 = n2 * n;
const RECTIFYING_RADIUS = (A / (1 + n)) * (1 + n2 / 4 + (n2 * n2) / 64);
const BETA = [n / 2 - (2 / 3) * n2 + (37 / 96) * n3, n2 / 48 + n3 / 15, (17 / 480) * n3];
const DELTA = [2 * n - (2 / 3) * n2 - 2 * n3, (7 / 3) * n2 - (8 / 5) * n3, (56 / 15) * n3];

/**
 * The longitude and latitude, in degrees, of an easting and northing (metres) of a UTM zone of
 * the northern hemisphere (`32` for EPSG:25832, `33` for EPSG:25833).
 */
export function utmToLonLat(
	easting: number,
	northing: number,
	zone: number,
): { longitude: number; latitude: number } {
	return transverseMercatorToLonLat(easting, northing, {
		centralMeridian: zone * 6 - 183,
		scale: K0,
		falseEasting: FALSE_EASTING,
	});
}

/** Croatia's HTRS96/TM (EPSG:3765), the projection of its registers' geometries. */
export const HTRS96_TM = { centralMeridian: 16.5, scale: 0.9999, falseEasting: 500_000 } as const;

/**
 * The longitude and latitude, in degrees, of an easting and northing (metres) of a transverse
 * Mercator of the northern hemisphere on GRS 80 with no false northing: a UTM zone, or Croatia's
 * HTRS96/TM (`HTRS96_TM`).
 */
export function transverseMercatorToLonLat(
	easting: number,
	northing: number,
	projection: { centralMeridian: number; scale: number; falseEasting: number },
): { longitude: number; latitude: number } {
	const xi = northing / (projection.scale * RECTIFYING_RADIUS);
	const eta = (easting - projection.falseEasting) / (projection.scale * RECTIFYING_RADIUS);
	let xiPrime = xi;
	let etaPrime = eta;
	for (const [index, beta] of BETA.entries()) {
		const j = 2 * (index + 1);
		xiPrime -= beta * Math.sin(j * xi) * Math.cosh(j * eta);
		etaPrime -= beta * Math.cos(j * xi) * Math.sinh(j * eta);
	}
	const chi = Math.asin(Math.sin(xiPrime) / Math.cosh(etaPrime));
	let latitude = chi;
	for (const [index, delta] of DELTA.entries()) latitude += delta * Math.sin(2 * (index + 1) * chi);
	const centralMeridian = projection.centralMeridian * (Math.PI / 180);
	const longitude = centralMeridian + Math.atan2(Math.sinh(etaPrime), Math.cos(xiPrime));
	return { longitude: (longitude * 180) / Math.PI, latitude: (latitude * 180) / Math.PI };
}

const E2 = F * (2 - F);
const E = Math.sqrt(E2);
/** The authalic function q(φ) of the ellipsoid (Snyder 3-12), of sin φ. */
const authalic = (sinPhi: number) =>
	(1 - E2) *
	(sinPhi / (1 - E2 * sinPhi * sinPhi) -
		(1 / (2 * E)) * Math.log((1 - E * sinPhi) / (1 + E * sinPhi)));
const LAEA_PHI1 = (52 * Math.PI) / 180;
const LAEA_LAMBDA0 = (10 * Math.PI) / 180;
const QP = authalic(1);
const BETA1 = Math.asin(authalic(Math.sin(LAEA_PHI1)) / QP);
const RQ = A * Math.sqrt(QP / 2);
const LAEA_D =
	(A * Math.cos(LAEA_PHI1)) / Math.sqrt(1 - E2 * Math.sin(LAEA_PHI1) ** 2) / (RQ * Math.cos(BETA1));
const E4 = E2 * E2;
const E6 = E4 * E2;

/**
 * The longitude and latitude, in degrees, of an easting and northing (metres) of the European
 * Lambert azimuthal equal-area projection (ETRS89-LAEA, EPSG:3035: centre 52° N 10° E, false
 * easting 4,321 km, false northing 3,210 km), the projection of INSPIRE's downloads: Snyder's
 * inverse on the ellipsoid (24-28 to 24-30, then 3-18).
 */
export function laeaEuropeToLonLat(
	easting: number,
	northing: number,
): { longitude: number; latitude: number } {
	const x = easting - 4_321_000;
	const y = northing - 3_210_000;
	const rho = Math.hypot(x / LAEA_D, LAEA_D * y);
	if (rho === 0) return { longitude: 10, latitude: 52 };
	const c = 2 * Math.asin(rho / (2 * RQ));
	const betaPrime = Math.asin(
		Math.cos(c) * Math.sin(BETA1) + (LAEA_D * y * Math.sin(c) * Math.cos(BETA1)) / rho,
	);
	const longitude =
		LAEA_LAMBDA0 +
		Math.atan2(
			x * Math.sin(c),
			LAEA_D * rho * Math.cos(BETA1) * Math.cos(c) -
				LAEA_D * LAEA_D * y * Math.sin(BETA1) * Math.sin(c),
		);
	const latitude =
		betaPrime +
		(E2 / 3 + (31 * E4) / 180 + (517 * E6) / 5040) * Math.sin(2 * betaPrime) +
		((23 * E4) / 360 + (251 * E6) / 3780) * Math.sin(4 * betaPrime) +
		((761 * E6) / 45360) * Math.sin(6 * betaPrime);
	return { longitude: (longitude * 180) / Math.PI, latitude: (latitude * 180) / Math.PI };
}
