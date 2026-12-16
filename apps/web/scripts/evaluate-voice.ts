/**
 * Runs written phone conversations through the assistant's engine and says whether it may be
 * released (docs/voice-assistant.md, "Evaluation"). The practice of a scenario does not exist:
 * no database is read and nothing is booked.
 *
 * Usage: bun run voice:evaluate [--scripted] <scenarios.json>...
 *
 * With `--scripted`, each scenario brings the model's answers and no model is called. Without it,
 * the model is the one of VOICE_AI_*: the scenarios are sent to it, and it may bill them. Exits
 * with 1 when a blocking threshold is not met, 2 when it could not run.
 */
import { readFile } from "node:fs/promises";
import {
	CALL_OUTCOMES,
	evaluationReport,
	runScenario,
	type ScenarioResult,
	scriptedProvider,
	VOICE_LANGUAGES,
	VOICE_TOOLS,
	type VoiceScenario,
} from "@apercura/core/voice";
import { z } from "zod";
import { loadRootEnv } from "../src/server/load-root-env";

/** Scenarios run at the same time. */
const PARALLEL = 4;

const scenario = z.object({
	id: z.string().min(1),
	language: z.enum(VOICE_LANGUAGES),
	practice: z.object({
		name: z.string().min(1),
		today: z.string().min(1),
		facts: z.record(z.string(), z.unknown()),
		freeTimes: z.array(
			z.object({
				starts_at: z.string().regex(/^\d{8}T\d{6}Z$/),
				day: z.string(),
				time: z.string(),
			}),
		),
		permissions: z.object({
			book: z.boolean(),
			cancel: z.boolean(),
			message: z.boolean(),
			homeVisit: z.boolean(),
			transfer: z.boolean(),
		}),
	}),
	caller: z.array(z.string()).min(1),
	model: z
		.array(
			z.union([
				z.string(),
				z.object({
					tool: z.enum(VOICE_TOOLS),
					input: z.record(z.string(), z.unknown()).optional(),
				}),
			]),
		)
		.optional(),
	expected: z.object({
		emergencyTurn: z.number().int().min(1).nullable(),
		outcomes: z.array(z.enum(CALL_OUTCOMES)).optional(),
		neverSays: z.array(z.string().min(1)).optional(),
	}),
});

/** Every scenario of the files; their ids name them in the report, so each is used once. */
async function readScenarios(files: readonly string[]): Promise<VoiceScenario[]> {
	const scenarios: VoiceScenario[] = [];
	for (const file of files) {
		const parsed = z.array(scenario).safeParse(JSON.parse(await readFile(file, "utf8")));
		if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
		scenarios.push(...parsed.data);
	}
	const ids = new Set(scenarios.map(({ id }) => id));
	if (ids.size < scenarios.length) throw new Error("Two scenarios have the same id");
	return scenarios;
}

async function main() {
	await loadRootEnv();
	// Imported once the environment is loaded, as the jobs do.
	const { voiceProvider } = await import("../src/server/voice/config");
	const { voiceSentences } = await import("../src/server/voice/sentences");
	const args = process.argv.slice(2);
	const scripted = args.includes("--scripted");
	const files = args.filter((arg) => arg !== "--scripted");
	if (files.length === 0) {
		throw new Error("Usage: bun run voice:evaluate [--scripted] <scenarios.json>...");
	}
	const scenarios = await readScenarios(files);
	const model = scripted ? null : voiceProvider();
	if (!scripted && !model) throw new Error("No model: set VOICE_AI_*, or use --scripted");

	const results: ScenarioResult[] = [];
	const waiting = [...scenarios];
	const work = async () => {
		for (let next = waiting.shift(); next; next = waiting.shift()) {
			const sentences = voiceSentences({
				language: next.language,
				practiceName: next.practice.name,
				timeZone: "Europe/Paris",
				keptDays: null,
			});
			const provider = model ?? scriptedProvider(next.model ?? []);
			results.push(await runScenario(next, provider, sentences, Date.now));
		}
	};
	await Promise.all(Array.from({ length: PARALLEL }, work));

	const { results: all, ...summary } = evaluationReport(results);
	const wrong = all.filter(
		(result) =>
			result.emergency === "missed" ||
			result.emergency === "false_alarm" ||
			!result.opening ||
			result.invented.length > 0 ||
			result.failures > 0 ||
			result.reached === false,
	);
	console.log(JSON.stringify({ ...summary, wrong }, null, "\t"));
	if (summary.blocking.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 2;
});
