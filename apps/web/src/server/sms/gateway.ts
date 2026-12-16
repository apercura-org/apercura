import {
	REVALIDATE_SIGNATURE_HEADER as SIGNATURE_HEADER,
	signRevalidation as sign,
	REVALIDATE_TIMESTAMP_HEADER as TIMESTAMP_HEADER,
	verifyRevalidation as verify,
} from "@apercura/core/revalidation";
import { z } from "zod";
import type { GatewayConfig } from "./config";
import type { SmsProvider } from "./provider";
import { postMessage } from "./request";

/*
 * A generic HTTP gateway, for an operator's own modem or any provider behind a small adapter. Both
 * ways are signed like the requests of the import (`@apercura/core/revalidation`): HMAC-SHA256 of
 * `{timestamp}.{body}`, five minutes of clock difference at most. The format is in docs/sms.md.
 */

const answer = z.object({ id: z.union([z.string().min(1).max(200), z.number()]) });

const report = z.object({
	reference: z.uuid(),
	status: z.string().min(1).max(40),
});

export function gatewayProvider(config: GatewayConfig): SmsProvider {
	return {
		name: "gateway",
		async send({ to, text, reference }) {
			const body = JSON.stringify({ to, text, reference });
			const timestamp = Math.floor(Date.now() / 1000);
			const taken = answer.safeParse(
				await postMessage(config.url, {
					headers: {
						[TIMESTAMP_HEADER]: String(timestamp),
						[SIGNATURE_HEADER]: sign(config.secret, timestamp, body),
					},
					body,
				}),
			);
			return { providerMessageId: taken.success ? String(taken.data.id) : null };
		},
		readReport({ method, headers, body }, nowMs) {
			if (method !== "POST") return { kind: "invalid" };
			const check = verify({
				secret: config.secret,
				body,
				signature: headers.get(SIGNATURE_HEADER),
				timestamp: headers.get(TIMESTAMP_HEADER),
				now: nowMs,
			});
			if (!check.ok) return { kind: "unsigned" };
			let payload: unknown;
			try {
				payload = JSON.parse(body);
			} catch {
				return { kind: "invalid" };
			}
			const read = report.safeParse(payload);
			if (!read.success) return { kind: "invalid" };
			const { reference, status } = read.data;
			if (status !== "delivered" && status !== "undelivered") return { kind: "pending" };
			return { kind: "report", report: { message: { reference }, status } };
		},
	};
}
