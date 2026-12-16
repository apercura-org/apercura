import { createHmac, timingSafeEqual } from "node:crypto";
import { BILLING_LIMITS } from "./config";

/**
 * Checks the `Stripe-Signature` header of a webhook against the bytes received
 * (https://docs.stripe.com/webhooks#verify-manually): the HMAC-SHA256 of `{t}.{body}` under the
 * endpoint's secret must be one of the `v1` entries (there are two while the secret is being
 * rolled), and `t` within five minutes of now. Every other entry is ignored: none is signed.
 */
export function isSignedByStripe(input: {
	body: Uint8Array;
	header: string | null;
	secret: string;
	nowMs: number;
}): boolean {
	const entries = (input.header ?? "").split(",").map((entry) => {
		const at = entry.indexOf("=");
		return [entry.slice(0, at).trim(), entry.slice(at + 1).trim()] as const;
	});
	const timestamp = entries.find(([name]) => name === "t")?.[1] ?? "";
	if (!/^\d{1,12}$/.test(timestamp)) return false;
	const expected = createHmac("sha256", input.secret)
		.update(`${timestamp}.`)
		.update(input.body)
		.digest();
	let matches = false;
	for (const [name, value] of entries) {
		if (name !== "v1" || !/^[0-9a-f]{64}$/.test(value)) continue;
		if (timingSafeEqual(Buffer.from(value, "hex"), expected)) matches = true;
	}
	const ageMs = Math.abs(input.nowMs - Number(timestamp) * 1000);
	return matches && ageMs <= BILLING_LIMITS.signatureToleranceMs;
}
