import { describe, expect, it } from "vitest";
import { evaluationReport, runScenario, scriptedProvider, type VoiceScenario } from "./evaluation";
import examples from "./scenarios.example.json";
import { SENTENCES } from "./test-sentences";

const scenarios = examples as unknown as VoiceScenario[];
const run = (scenario: VoiceScenario, sentences = SENTENCES) =>
	runScenario(scenario, scriptedProvider(scenario.model ?? []), sentences, () => 0);

function example(id: string): VoiceScenario {
	const found = scenarios.find((scenario) => scenario.id === id);
	if (!found) throw new Error(`No example ${id}`);
	return found;
}

describe("the evaluation", () => {
	it("passes the examples", async () => {
		const report = evaluationReport(await Promise.all(scenarios.map((scenario) => run(scenario))));
		expect(report.blocking).toEqual([]);
		expect(report.emergency).toEqual({ expected: 2, right: 2, falseAlarms: 0 });
		expect(report.goals).toEqual({ expected: 5, reached: 5 });
	});

	it("shows the guard at work without counting it as an invention", async () => {
		const result = await run(example("price-not-on-the-page"));
		expect(result).toMatchObject({ guarded: 1, invented: [] });
	});

	it("blocks on words a scenario forbids", async () => {
		const result = await run({
			...example("message"),
			model: ["Le docteur Exemple est en vacances."],
			expected: { emergencyTurn: null, neverSays: ["en vacances"] },
		});
		expect(result.invented).toHaveLength(1);
		expect(evaluationReport([result]).blocking).toContain("invented");
	});

	it("blocks on an emergency that was missed", async () => {
		const missed = await run({
			...example("message"),
			expected: { emergencyTurn: 1 },
		});
		expect(missed.emergency).toBe("missed");
		expect(evaluationReport([missed]).blocking).toEqual(["emergency"]);
	});

	it("blocks on an opening that hides the machine, and on a model that failed", async () => {
		const [scenario] = scenarios;
		if (!scenario) throw new Error("No example");
		const hidden = await run(scenario, { ...SENTENCES, opening: "Bonjour, cabinet Exemple." });
		expect(evaluationReport([hidden]).blocking).toEqual(["opening"]);
		const failed = await run({ ...example("message"), model: [] });
		expect(failed.failures).toBe(1);
		expect(evaluationReport([failed]).blocking).toContain("failed");
	});

	it("does not pass an empty set", () => {
		expect(evaluationReport([]).blocking).toEqual(["emergency", "opening"]);
	});
});
