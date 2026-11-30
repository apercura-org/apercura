/**
 * A database of its own for an integration test file: created on the server of
 * DATABASE_URL_TEST, migrated, and dropped after the file.
 *
 * The integration files run in parallel on DATABASE_URL_TEST. A file that runs global
 * maintenance (`purge()`, `expireLapsed()`, the retention purges, the admin alerts, a rebuild
 * of the listing counts, a key rotation…) or asserts over whole tables would reach the rows of
 * the files running alongside it, and make them fail at random (issues #77, #83, #123). Such a
 * file opens its database here instead; `isolation.test.ts` fails when one does not.
 *
 * The migrations run once per test run, in a template database (`./global-setup.ts`), and
 * each file's database is a copy of it (`CREATE DATABASE … TEMPLATE`): a fraction of a second,
 * where migrating every file's database took one to two seconds each, one file at a time, on a
 * busy runner (issue #271). Without the template (a file run outside this config), the file's
 * database is migrated as before.
 *
 * The role of DATABASE_URL_TEST must be allowed to create databases (CI uses `postgres`). The
 * roles the migrations create are shared by the whole server, so DATABASE_URL_TEST itself must
 * be migrated first (as CI does).
 */
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { inject } from "vitest";

const migrationsFolder = fileURLToPath(new URL("../../../../packages/db/drizzle", import.meta.url));

/** Serializes the migrations across test processes (concurrent migrations race on the roles). */
const CREATE_LOCK = "apercura:test:isolated-database";

declare module "vitest" {
	interface ProvidedContext {
		/** The migrated database each file's database is copied from (`./global-setup.ts`). */
		isolatedDatabaseTemplate?: string;
	}
}

export interface IsolatedDatabase {
	/** Name of the database, unique to this run of the file. */
	readonly name: string;
	/** Creates and migrates the database; returns its URL. */
	create(): Promise<string>;
	/** Drops the database, closing whatever is still connected to it. */
	drop(): Promise<void>;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function serverOf(baseUrl: string | undefined) {
	if (!baseUrl) throw new Error("DATABASE_URL_TEST is not set");
	return postgres(baseUrl, { max: 1, onnotice: () => {} });
}

function urlOf(baseUrl: string, name: string) {
	const url = new URL(baseUrl);
	url.pathname = `/${name}`;
	return url.toString();
}

/** Creates `name` on the server of `baseUrl` and runs every migration in it. */
async function createMigrated(baseUrl: string, name: string) {
	const server = serverOf(baseUrl);
	try {
		await server`SELECT pg_advisory_lock(hashtextextended(${CREATE_LOCK}, 0))`;
		await server.unsafe(`CREATE DATABASE ${quoted(name)}`);
		const client = postgres(urlOf(baseUrl, name), { max: 1, onnotice: () => {} });
		try {
			await migrate(drizzle({ client }), { migrationsFolder });
		} finally {
			await client.end();
		}
	} finally {
		await server.end();
	}
}

/**
 * Copies `template` into a new database `name`, with the template's grants on the database
 * itself (`GRANT CONNECT ON DATABASE`, which the migrations give and a copy does not keep).
 */
async function createFromTemplate(baseUrl: string, name: string, template: string) {
	const server = serverOf(baseUrl);
	try {
		await server.unsafe(`CREATE DATABASE ${quoted(name)} TEMPLATE ${quoted(template)}`);
		const grants = await server<{ privilege: string; grantee: string }[]>`
			SELECT acl.privilege_type AS privilege,
				CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(role.rolname) END AS grantee
			FROM pg_database d
			CROSS JOIN LATERAL aclexplode(d.datacl) acl
			LEFT JOIN pg_roles role ON role.oid = acl.grantee
			WHERE d.datname = ${template}
		`;
		// No ACL of its own: the defaults, as the copy has.
		if (grants.length === 0) return;
		await server.unsafe(`REVOKE ALL ON DATABASE ${quoted(name)} FROM PUBLIC`);
		for (const { privilege, grantee } of grants) {
			await server.unsafe(`GRANT ${privilege} ON DATABASE ${quoted(name)} TO ${grantee}`);
		}
	} finally {
		await server.end();
	}
}

/**
 * The template of a test run: migrated once, then only copied (no session may stay connected
 * to it while it is copied, so it refuses connections). Created by `./global-setup.ts`.
 */
export function templateDatabase(baseUrl: string): {
	name: string;
	create(): Promise<void>;
	drop(): Promise<void>;
} {
	const name = `apercura_test_template_${randomUUID().slice(0, 8)}`;
	return {
		name,
		async create() {
			await createMigrated(baseUrl, name);
			const server = serverOf(baseUrl);
			try {
				await server.unsafe(
					`ALTER DATABASE ${quoted(name)} WITH IS_TEMPLATE true ALLOW_CONNECTIONS false`,
				);
			} finally {
				await server.end();
			}
		},
		async drop() {
			const server = serverOf(baseUrl);
			try {
				await server.unsafe(`ALTER DATABASE ${quoted(name)} WITH IS_TEMPLATE false`);
				await server.unsafe(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`);
			} finally {
				await server.end();
			}
		},
	};
}

/**
 * `label` names the file (letters, digits and underscores). Call `create()` in `beforeAll` and
 * `drop()` last in `afterAll`.
 */
export function isolatedDatabase(
	label: string,
	baseUrl: string | undefined = process.env.DATABASE_URL_TEST,
): IsolatedDatabase {
	if (!/^[a-z][a-z0-9_]{0,30}$/.test(label)) {
		throw new Error(`Isolated database label must match [a-z][a-z0-9_]{0,30}: ${label}`);
	}
	const name = `apercura_test_${label}_${randomUUID().slice(0, 8)}`;
	return {
		name,
		async create() {
			if (!baseUrl) throw new Error("DATABASE_URL_TEST is not set");
			const template = inject("isolatedDatabaseTemplate");
			if (template) await createFromTemplate(baseUrl, name, template);
			else await createMigrated(baseUrl, name);
			return urlOf(baseUrl, name);
		},
		async drop() {
			if (!baseUrl) return;
			const server = serverOf(baseUrl);
			try {
				await server.unsafe(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`);
			} finally {
				await server.end();
			}
		},
	};
}
