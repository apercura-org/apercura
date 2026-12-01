import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// Playwright specs live in e2e/ and run with `test:e2e`.
const TESTS = ["src/**/*.test.ts", "cache-handler/**/*.test.ts"];

/**
 * Files that write production's volumes (hundreds of thousands of rows) before their tests: run
 * after every other file, on their own, so that the database's CPU is theirs. Next to the other
 * integration files they doubled the setup of those files (beyond the 10 s of a hook, issue
 * #271) and their own timings measured the load of the others.
 */
const PRODUCTION_VOLUMES = [
	"src/server/queries/places.integration.test.ts",
	"src/server/queries/search-volumes.integration.test.ts",
];

export default defineConfig({
	// Markdown files (the guides) are imported as their text, as Turbopack does in the app.
	plugins: [
		{
			name: "markdown-as-text",
			transform(code, id) {
				return id.endsWith(".md")
					? { code: `export default ${JSON.stringify(code)};`, map: null }
					: null;
			},
		},
	],
	resolve: {
		alias: {
			"~": fileURLToPath(new URL("./src", import.meta.url)),
			"server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
		},
	},
	test: {
		env: { SKIP_ENV_VALIDATION: "1" },
		// The migrated template the integration files' databases are copied from.
		globalSetup: ["src/test/global-setup.ts"],
		// next-intl imports `next/navigation` without an extension: let Vite resolve it.
		server: { deps: { inline: ["next-intl"] } },
		projects: [
			{
				extends: true,
				test: {
					name: "web",
					include: TESTS,
					exclude: [...configDefaults.exclude, ...PRODUCTION_VOLUMES],
				},
			},
			{
				extends: true,
				test: {
					name: "production-volumes",
					include: PRODUCTION_VOLUMES,
					// After the "web" group (0) is done.
					sequence: { groupOrder: 1 },
				},
			},
		],
	},
});
