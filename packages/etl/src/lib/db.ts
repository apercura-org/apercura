import { DUTY_LOCK_KEY, IMPORT_LOCK_KEY } from "@apercura/core";
import postgres from "postgres";

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;

/** Connection pool of the import. A few connections: one holds the advisory lock. */
export function connect(url: string): Sql {
	return postgres(url, {
		max: 4,
		onnotice: logDatabaseWarning,
		connection: { application_name: "apercura-etl" },
	});
}

/**
 * Prints PostgreSQL's warnings to stderr and drops its notices (`NOTICE: relation ... already
 * exists, skipping` and the like). A warning is how PostgreSQL reports what it did not do without
 * failing the statement: "permission denied to analyze ..., skipping it" went unseen in every
 * production import until #345.
 */
export function logDatabaseWarning(notice: postgres.Notice): void {
	if (notice.severity !== "WARNING") return;
	console.error(`PostgreSQL warning: ${notice.message}${notice.code ? ` (${notice.code})` : ""}`);
}

/** Advisory lock key shared by every import run ("apercura-etl"), and tried by the app. */
export const ETL_LOCK_KEY = IMPORT_LOCK_KEY;

/**
 * Environment variable through which `etl:release-tasks` hands the lock it holds to the import it
 * starts: the backend pid of its connection that holds the lock. Internal, never set by hand.
 */
export const LOCK_HOLDER_ENV = "ETL_IMPORT_LOCK_HOLDER";

/**
 * Takes the import's session advisory lock on a reserved connection, so two
 * imports never run at the same time. Returns a release function, or null when
 * another import holds the lock.
 *
 * Started by `etl:release-tasks` (`ETL_IMPORT_LOCK_HOLDER` set), an import runs under the lock its
 * parent holds for the whole batch: it checks in `pg_locks` that this backend really holds it,
 * and otherwise refuses as if another import held it.
 */
export async function acquireImportLock(
	sql: Sql,
	env: NodeJS.ProcessEnv = process.env,
): Promise<(() => Promise<void>) | null> {
	const holder = env[LOCK_HOLDER_ENV];
	if (holder) {
		return (await importLockHeldBy(sql, Number(holder))) ? async () => {} : null;
	}
	const held = await holdImportLock(sql);
	return held ? held.release : null;
}

/**
 * Takes the import's lock as `acquireImportLock` does, and also returns the backend pid of the
 * connection that holds it, for the imports `etl:release-tasks` starts under it.
 */
export async function holdImportLock(
	sql: Sql,
): Promise<{ pid: number; release: () => Promise<void> } | null> {
	const reserved = await sql.reserve();
	const [row] = await reserved<{ locked: boolean; pid: number }[]>`
		SELECT pg_try_advisory_lock(${ETL_LOCK_KEY}) AS locked, pg_backend_pid() AS pid
	`;
	if (!row?.locked) {
		reserved.release();
		return null;
	}
	return {
		pid: row.pid,
		release: async () => {
			try {
				await reserved`SELECT pg_advisory_unlock(${ETL_LOCK_KEY})`;
			} finally {
				reserved.release();
			}
		},
	};
}

/**
 * Takes the on-duty pharmacies' session advisory lock (`DUTY_LOCK_KEY`) on a reserved connection,
 * so two duty refreshes never run at the same time. Not the import's lock: an hourly refresh never
 * waits for a weekly import, nor makes one starting meanwhile fail. Returns a release function, or
 * null when another refresh holds it.
 */
export async function acquireDutyLock(sql: Sql): Promise<(() => Promise<void>) | null> {
	const reserved = await sql.reserve();
	const [row] = await reserved<{ locked: boolean }[]>`
		SELECT pg_try_advisory_lock(${DUTY_LOCK_KEY}) AS locked
	`;
	if (!row?.locked) {
		reserved.release();
		return null;
	}
	return async () => {
		try {
			await reserved`SELECT pg_advisory_unlock(${DUTY_LOCK_KEY})`;
		} finally {
			reserved.release();
		}
	};
}

/** Whether the backend `pid` holds the import's lock in this database (read from `pg_locks`). */
export async function importLockHeldBy(sql: Sql, pid: number): Promise<boolean> {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	const [row] = await sql<{ held: boolean }[]>`
		SELECT EXISTS (
			SELECT 1 FROM pg_locks
			WHERE locktype = 'advisory' AND granted AND objsubid = 1 AND pid = ${pid}
				AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
				AND classid = (${ETL_LOCK_KEY}::bigint >> 32)::oid
				AND objid = (${ETL_LOCK_KEY}::bigint & 4294967295)::oid
		) AS held
	`;
	return row?.held ?? false;
}
