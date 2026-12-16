import { describe, expect, it } from "vitest";
import { voiceProvider, workerSecret } from "./config";
import { voiceAssistantEnabled } from "./enabled";

const env = (values: Record<string, string>) => ({ NODE_ENV: "test", ...values }) as const;

describe("the settings of the phone assistant", () => {
	it("is off by default, and without online booking", () => {
		expect(voiceAssistantEnabled(env({ FEATURE_BOOKING: "true" }))).toBe(false);
		expect(voiceAssistantEnabled(env({ FEATURE_VOICE_ASSISTANT: "true" }))).toBe(false);
		expect(
			voiceAssistantEnabled(env({ FEATURE_BOOKING: "true", FEATURE_VOICE_ASSISTANT: "1" })),
		).toBe(true);
	});

	it("has a model only when all it needs is there", () => {
		expect(voiceProvider(env({}))).toBeNull();
		expect(voiceProvider(env({ VOICE_AI_API_KEY: "synthetic-key" }))).not.toBeNull();
		const local = { VOICE_AI_PROVIDER: "openai-compatible", VOICE_AI_BASE_URL: "http://a/v1" };
		expect(voiceProvider(env(local))).toBeNull();
		expect(voiceProvider(env({ ...local, VOICE_AI_MODEL: "local-model" }))).not.toBeNull();
	});

	it("takes no real call without the worker's key", () => {
		expect(workerSecret(env({ VOICE_WORKER_SECRET: "" }))).toBeNull();
	});
});
