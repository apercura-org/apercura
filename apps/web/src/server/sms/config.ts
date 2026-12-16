import { bookingEnabled } from "../booking/config";
import { SMS_CAP } from "./cap";

const isOn = (value: string | undefined) => value === "true" || value === "1";

/** The server's own modem or gateway, behind an address it signs its requests to (docs/sms.md). */
export interface GatewayConfig {
	provider: "gateway";
	url: string;
	secret: string;
}

/** An SMS account at OVHcloud (France). */
export interface OvhConfig {
	provider: "ovhcloud";
	/** Its service account: an OAuth2 client whose policy allows sending, and nothing else. */
	clientId: string;
	clientSecret: string;
	/** The account's name, `sms-xx00000-1`. */
	serviceName: string;
	/** Name the messages come from, validated by OVHcloud: its short numbers refuse links. */
	sender: string;
	/** Key the delivery reports must carry in their address; without it none is accepted. */
	reportKey: string | null;
}

export type SmsConfig = GatewayConfig | OvhConfig;

/** The provider SMS_PROVIDER names, when all it needs is set; null otherwise. */
export function smsConfig(env: NodeJS.ProcessEnv = process.env): SmsConfig | null {
	if (env.SMS_PROVIDER === "gateway") {
		return env.SMS_GATEWAY_URL && env.SMS_GATEWAY_SECRET
			? { provider: "gateway", url: env.SMS_GATEWAY_URL, secret: env.SMS_GATEWAY_SECRET }
			: null;
	}
	if (env.SMS_PROVIDER === "ovhcloud") {
		const {
			SMS_OVH_CLIENT_ID: clientId,
			SMS_OVH_CLIENT_SECRET: clientSecret,
			SMS_OVH_SERVICE_NAME: serviceName,
			SMS_OVH_SENDER: sender,
		} = env;
		return clientId && clientSecret && serviceName && sender
			? {
					provider: "ovhcloud",
					clientId,
					clientSecret,
					serviceName,
					sender,
					reportKey: env.SMS_OVH_REPORT_KEY || null,
				}
			: null;
	}
	return null;
}

/**
 * Whether text message reminders exist on this server (FEATURE_SMS, off by default): part of
 * online booking, and nothing without a provider. The clean-up of what is stored does not ask.
 */
export function smsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return bookingEnabled(env) && isOn(env.FEATURE_SMS) && smsConfig(env) !== null;
}

/** Message parts one practice may send in a month, at most (SMS_MONTHLY_CAP). */
export function serverMonthlyCap(env: NodeJS.ProcessEnv = process.env): number {
	const value = Number(env.SMS_MONTHLY_CAP || SMS_CAP.fallback);
	return Number.isInteger(value) && value >= SMS_CAP.min && value <= SMS_CAP.max
		? value
		: SMS_CAP.fallback;
}

/** Limits of the sending, kept together so the tests and the docs read the same ones. */
export const SMS_LIMITS = {
	/** One request to the provider. */
	requestTimeoutMs: 15_000,
	/** A message being sent for longer than this was interrupted: it is never sent again. */
	leaseMs: 2 * 60_000,
	/**
	 * Stripe is told of a message's parts this long after they were counted (docs/billing.md): well
	 * past the lease, so that one the provider refused was given back before.
	 */
	billingHoldMs: 10 * 60_000,
	/** Time one `jobs:tick` gives to the provider; what is left waits for the next one. */
	tickBudgetMs: 60_000,
	/** A reminder this close to the appointment is of no use any more. */
	minLeadMs: 3 * 3_600_000,
	/** Messages of appointments that are over are kept this long: the month's count reads them. */
	retentionMs: 62 * 86_400_000,
	/** Characters of the practice's name in a message. */
	nameLength: 40,
	reportMaxBytes: 16 * 1024,
} as const;
