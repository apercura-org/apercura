/**
 * The import status answers the functions' rows, never stored, and says nothing of a failure:
 * a database error's message (a host, a role) never leaves it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn<(text: string) => Promise<unknown[]>>();

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("~/server/db", () => ({
	getSql: () => (strings: TemplateStringsArray) => query(strings.join("?")),
}));

beforeEach(() => {
	vi.stubEnv("DATABASE_URL", "postgres://status@localhost/apercura");
});

afterEach(() => {
	vi.unstubAllEnvs();
	query.mockReset();
});

describe("GET /api/status/imports", () => {
	it("answers 200 with the release tasks and the imports, never stored", async () => {
		query.mockImplementation(async (text) =>
			text.includes("release_task_status")
				? [
						{
							task_id: "382-es-reimport",
							state: "succeeded",
							attempts: 1,
							failures: 0,
							interruptions: 0,
							last_status: "succeeded",
							last_started_at: new Date("2026-12-05T02:00:00Z"),
							last_finished_at: new Date("2026-12-05T02:40:00Z"),
							last_exit_code: 0,
							failure_class: null,
							block_class: null,
							approval_bound: null,
							blocked_guards: null,
						},
					]
				: [
						{
							source: "es",
							status: "succeeded",
							started_at: new Date("2026-12-05T02:00:00Z"),
							finished_at: new Date("2026-12-05T02:40:00Z"),
							last_succeeded_at: new Date("2026-12-05T02:40:00Z"),
							failed_guards: [],
							left_out: [],
						},
					],
		);
		const { GET } = await import("./route");
		const response = await GET();
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const body = await response.json();
		expect(body).toMatchObject({
			status: "ok",
			releaseTasks: [{ id: "382-es-reimport", state: "succeeded", attempts: 1 }],
			imports: [{ source: "es", status: "succeeded", leftOut: [] }],
		});
	});

	it("answers 503 without saying why when the database fails", async () => {
		query.mockRejectedValue(new Error("password authentication failed for user apercura_app"));
		const { GET } = await import("./route");
		const response = await GET();
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ status: "unavailable" });
	});

	it("answers 503 without a database", async () => {
		vi.stubEnv("DATABASE_URL", "");
		const { GET } = await import("./route");
		const response = await GET();
		expect(response.status).toBe(503);
		expect(query).not.toHaveBeenCalled();
	});
});
