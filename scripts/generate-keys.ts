/**
 * Prints fresh random secrets for a local `.env` file: 32 random bytes each, encoded as base64,
 * and the key pair of Web Push (P-256, base64url). Keep it in step with `apercura keys`
 * (docker/apercura.sh).
 */
import { generateKeyPairSync, randomBytes } from "node:crypto";

const key = (): string => randomBytes(32).toString("base64");

console.log(`ENCRYPTION_KEYS=1:${key()}`);
console.log("ENCRYPTION_ACTIVE_KEY=1");
console.log(`BLIND_INDEX_KEY=${key()}`);
console.log(`BETTER_AUTH_SECRET=${key()}`);
console.log(`RATE_LIMIT_KEY=${key()}`);
console.log(`ALTCHA_HMAC_KEY=${key()}`);
console.log(`REVALIDATE_SECRET=${key()}`);
console.log(`JOBS_SECRET=${key()}`);

const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
	format: "jwk",
});
const point = Buffer.concat([
	Buffer.of(4),
	Buffer.from(x ?? "", "base64url"),
	Buffer.from(y ?? "", "base64url"),
]);
// Commented out: the app wants the three VAPID variables or none, and the subject is yours.
console.log("# Web Push, optional: uncomment the three, with your own contact as the subject.");
console.log(`# VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`# VAPID_PRIVATE_KEY=${d}`);
console.log("# VAPID_SUBJECT=mailto:contact@example.org");
