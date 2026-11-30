/**
 * Once per test run, before any file: the migrated template each integration file's own
 * database is copied from (`isolatedDatabase()`, ./isolated-database.ts), dropped at the end.
 * Nothing to do without DATABASE_URL_TEST (the integration files are skipped).
 */
import type { TestProject } from "vitest/node";
import { templateDatabase } from "./isolated-database";

export default async function setup(project: TestProject) {
	const baseUrl = process.env.DATABASE_URL_TEST;
	if (!baseUrl) return;
	const template = templateDatabase(baseUrl);
	await template.create();
	project.provide("isolatedDatabaseTemplate", template.name);
	return () => template.drop();
}
