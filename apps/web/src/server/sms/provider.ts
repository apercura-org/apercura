import { type SmsConfig, smsConfig } from "./config";
import { gatewayProvider } from "./gateway";
import { ovhProvider } from "./ovhcloud";

export interface SmsMessage {
	/** Number in E.164, a French mobile one. */
	to: string;
	text: string;
	/** Identifies the message on our side (a random id, nothing about the patient). */
	reference: string;
}

/**
 * Why a message did not leave. `retry`: the provider did not take it, for a reason that may pass.
 * `refused`: it never will. `unknown`: it may have left, and is never sent again.
 */
export type SmsFailure = "retry" | "refused" | "unknown";

/** Carries a code only: the provider's words may quote the number, and never reach a log or a row. */
export class SmsError extends Error {
	constructor(
		readonly failure: SmsFailure,
		readonly code: string,
	) {
		super(code);
		this.name = "SmsError";
	}
}

/** A request on the delivery report route, as a provider reads it. */
export interface ReportRequest {
	method: string;
	query: URLSearchParams;
	headers: Headers;
	body: string;
}

export interface DeliveryReport {
	/** Which message: our own reference, or the provider's number for it. */
	message: { reference: string } | { providerMessageId: string };
	status: "delivered" | "undelivered";
}

export type ReportReading =
	/** The signature or the key is missing or wrong. */
	| { kind: "unsigned" }
	| { kind: "invalid" }
	/** An intermediate state, of which nothing is kept. */
	| { kind: "pending" }
	| { kind: "report"; report: DeliveryReport };

export interface SmsProvider {
	name: SmsConfig["provider"];
	/** Hands a message over. Throws an {@link SmsError} unless the provider took it. */
	send(message: SmsMessage): Promise<{ providerMessageId: string | null }>;
	/** Checks and reads a delivery report. */
	readReport(request: ReportRequest, nowMs: number): ReportReading;
}

/** The provider this server is set up with; null when there is none. */
export function configuredProvider(env: NodeJS.ProcessEnv = process.env): SmsProvider | null {
	const config = smsConfig(env);
	if (!config) return null;
	return config.provider === "gateway" ? gatewayProvider(config) : ovhProvider(config);
}
