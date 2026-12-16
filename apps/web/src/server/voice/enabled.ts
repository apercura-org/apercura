import { bookingEnabled } from "~/server/booking/config";

/*
 * Whether the phone assistant exists here. Apart from `config.ts`, whose providers the proxy and
 * the pages have no use for.
 */

/**
 * The market of the assistant: the emergency numbers it gives (15 and 112) are France's, and so is
 * online booking.
 */
export const VOICE_COUNTRY = "FR";

/**
 * Whether practices have the phone assistant (FEATURE_VOICE_ASSISTANT, off by default): it books,
 * so never without online booking. The clean-up does not ask: data goes with the flag off.
 */
export function voiceAssistantEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return (
		bookingEnabled(env) &&
		(env.FEATURE_VOICE_ASSISTANT === "true" || env.FEATURE_VOICE_ASSISTANT === "1")
	);
}
