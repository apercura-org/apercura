-- Custom migration (#382): a public, read-only status of the imports, for `GET /api/status/imports`.
--
-- Nobody can read production's database or its logs, so when a release task does not take effect
-- (`374-es-reimport`: blocked or given up at night, then left), nobody can tell why without
-- reproducing the whole import (#364, #382). These two functions answer what the runner and the
-- imports recorded, reduced to what is safe to publish: states, counts, times, exit codes, guard
-- names and their measure, classes of failure. Never a column of free text (`detail`, `error`, a
-- guard's `detail`, a list's error), a command line, a file, a URL or a row of data: what they read
-- from such a column is a fixed word picked by a pattern, or the digits of a share.
--
-- - `directory.release_task_status()`: one row per release task the runner attempted
--   (`release_task_runs`), with its state as `taskStates` (packages/etl/src/release-runner.ts)
--   derives it: a succeeded, blocked or skipped attempt ends a task; failures and interruptions
--   give it up at their caps (MAX_ATTEMPTS, MAX_INTERRUPTIONS: the parameters' defaults, which
--   a test keeps equal); a skip because a task it runs after "was given up" holds only while that
--   task still is.
-- - `directory.import_run_status()`: one row per import source (`etl_runs.source`), its last run
--   that was not a dry run: status, times, the names of the guards that failed, the lists left
--   out (`stats.sourceErrors` keys, with the stage they failed at), and the last success.
--
-- SECURITY DEFINER, owned by the migration role, with a fixed search path: `apercura_app` holds
-- no privilege on `release_task_runs` (0044), and the functions return nothing else of it. Only
-- the app and the read-only role may call them. New functions, nothing existing changes.
-- The failed guards of an import run (`etl_runs.guards`), without their `detail`: the name (a
-- name out of the pattern reads `guard`), whether an approval may override it, and its measure,
-- the share the detail ends with (`… (42.03%)`), digits only.
CREATE FUNCTION directory.failed_guards(p_guards jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
	SELECT coalesce(jsonb_agg(jsonb_build_object(
		'name', CASE WHEN g ->> 'name' ~ '^[A-Za-z0-9_.:-]{1,80}$' THEN g ->> 'name' ELSE 'guard' END,
		'approvable', coalesce(g -> 'approvable' = 'true'::jsonb, false),
		'share', substring(g ->> 'detail' FROM '\(([0-9]{1,6}(\.[0-9]{1,4})?)%\)\s*$')::numeric / 100
	) ORDER BY ordinality), '[]'::jsonb)
	FROM jsonb_array_elements(
		CASE WHEN jsonb_typeof(p_guards) = 'array' THEN p_guards ELSE '[]'::jsonb END
	) WITH ORDINALITY AS item(g, ordinality)
	WHERE jsonb_typeof(g) = 'object' AND g -> 'ok' = 'false'::jsonb
$$;
--> statement-breakpoint

CREATE FUNCTION directory.release_task_status(
	p_max_attempts integer DEFAULT 3,
	p_max_interruptions integer DEFAULT 10
)
RETURNS TABLE (
	task_id text,
	state text,
	attempts integer,
	failures integer,
	interruptions integer,
	last_status text,
	last_started_at timestamptz,
	last_finished_at timestamptz,
	last_exit_code integer,
	failure_class text,
	block_class text,
	approval_bound numeric,
	blocked_guards jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
	WITH runs AS (
		SELECT r.id, r.task_id, r.attempt, r.status, r.started_at, r.finished_at, r.exit_code,
			r.etl_run_id, r.approved_run_id, r.detail,
			CASE WHEN r.status = 'skipped'
				THEN substring(r.detail FROM '^([a-z0-9][a-z0-9-]*) was given up$')
			END AS given_up_dependency
		FROM directory.release_task_runs r
		WHERE r.task_id ~ '^[a-z0-9][a-z0-9-]*$'
	),
	counts AS (
		SELECT runs.task_id,
			greatest(max(runs.attempt), count(*))::integer AS attempts,
			(count(*) FILTER (WHERE runs.status = 'failed'))::integer AS failures,
			(count(*) FILTER (WHERE runs.status = 'interrupted'))::integer AS interruptions,
			min(runs.id) AS first_id
		FROM runs
		GROUP BY runs.task_id
	),
	-- Each task's state, any skip taken as final: what a skip after a given-up task looks at.
	base AS (
		SELECT c.task_id,
			coalesce(
				(
					SELECT r.status FROM runs r
					WHERE r.task_id = c.task_id AND r.status IN ('succeeded', 'blocked', 'skipped')
					ORDER BY r.id LIMIT 1
				),
				CASE
					WHEN c.failures >= p_max_attempts OR c.interruptions >= p_max_interruptions
						THEN 'gave_up'
					ELSE 'pending'
				END
			) AS state
		FROM counts c
	),
	states AS (
		SELECT c.*,
			(
				SELECT r.status FROM runs r
				LEFT JOIN base d ON d.task_id = r.given_up_dependency
				WHERE r.task_id = c.task_id
					AND (
						r.status IN ('succeeded', 'blocked')
						OR (
							r.status = 'skipped'
							AND (r.given_up_dependency IS NULL OR d.state IN ('gave_up', 'blocked'))
						)
					)
				ORDER BY r.id LIMIT 1
			) AS final_status
		FROM counts c
	),
	last AS (
		SELECT DISTINCT ON (runs.task_id) runs.*
		FROM runs
		ORDER BY runs.task_id, runs.id DESC
	)
	SELECT s.task_id,
		CASE
			WHEN s.final_status IS NOT NULL THEN s.final_status
			WHEN s.failures >= p_max_attempts OR s.interruptions >= p_max_interruptions THEN 'gave_up'
			ELSE 'pending'
		END AS state,
		s.attempts,
		s.failures,
		s.interruptions,
		l.status AS last_status,
		l.started_at AS last_started_at,
		l.finished_at AS last_finished_at,
		l.exit_code AS last_exit_code,
		CASE
			WHEN l.status = 'interrupted' THEN 'interrupted'
			WHEN l.status <> 'failed' THEN NULL
			WHEN l.approved_run_id IS NOT NULL THEN 'approval_failed'
			WHEN l.exit_code IS NULL THEN 'runner_error'
			WHEN l.exit_code = 3 THEN 'source_left_out'
			ELSE 'import_failed'
		END AS failure_class,
		CASE
			WHEN l.status <> 'blocked' THEN NULL
			WHEN l.approved_run_id IS NOT NULL THEN 'blocked_after_approval'
			WHEN e.status IS DISTINCT FROM 'blocked' THEN 'no_blocked_run'
			WHEN l.detail LIKE '%: no approval bound: %' THEN 'no_approval_bound'
			WHEN l.detail LIKE '% is above the task''s bound %' THEN 'above_approval_bound'
			WHEN l.detail LIKE '% is outside the task''s bound%' THEN 'not_approvable'
			ELSE 'blocked'
		END AS block_class,
		CASE WHEN l.status = 'blocked' THEN
			(substring(l.detail FROM ' is above the task''s bound ([0-9]{1,3}(\.[0-9]{1,4})?)%')::numeric
				/ 100)
		END AS approval_bound,
		CASE WHEN l.status = 'blocked' THEN directory.failed_guards(e.guards) END AS blocked_guards
	FROM states s
	JOIN last l ON l.task_id = s.task_id
	LEFT JOIN directory.etl_runs e ON e.id = l.etl_run_id
	ORDER BY s.first_id
$$;
--> statement-breakpoint

CREATE FUNCTION directory.import_run_status()
RETURNS TABLE (
	source text,
	status text,
	started_at timestamptz,
	finished_at timestamptz,
	last_succeeded_at timestamptz,
	failed_guards jsonb,
	left_out jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
	WITH last AS (
		SELECT DISTINCT ON (r.source) r.id
		FROM directory.etl_runs r
		WHERE NOT r.dry_run AND r.source ~ '^[a-z0-9][a-z0-9_-]{0,39}$'
		ORDER BY r.source, r.id DESC
	)
	SELECT r.source,
		CASE WHEN r.status ~ '^[a-z_]{1,20}$' THEN r.status ELSE 'unknown' END AS status,
		r.started_at,
		r.finished_at,
		(
			SELECT max(ok.finished_at) FROM directory.etl_runs ok
			WHERE ok.source = r.source AND ok.status = 'succeeded' AND NOT ok.dry_run
		) AS last_succeeded_at,
		(
			SELECT coalesce(jsonb_agg(guard ->> 'name'), '[]'::jsonb)
			FROM jsonb_array_elements(directory.failed_guards(r.guards)) AS guard
		) AS failed_guards,
		(
			SELECT coalesce(jsonb_agg(jsonb_build_object(
				'source', e.key,
				'stage', coalesce(substring(e.value #>> '{}' FROM '^(fetch|parse|guards):'), 'other')
			) ORDER BY e.key), '[]'::jsonb)
			FROM jsonb_each(
				CASE WHEN jsonb_typeof(r.stats -> 'sourceErrors') = 'object'
					THEN r.stats -> 'sourceErrors' ELSE '{}'::jsonb END
			) AS e
			WHERE e.key ~ '^[A-Za-z0-9_.:-]{1,80}$'
		) AS left_out
	FROM last
	JOIN directory.etl_runs r ON r.id = last.id
	ORDER BY r.source
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION directory.release_task_status(integer, integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION directory.import_run_status() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION directory.failed_guards(jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.release_task_status(integer, integer)
	TO apercura_app, apercura_readonly;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.import_run_status() TO apercura_app, apercura_readonly;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.failed_guards(jsonb) TO apercura_app, apercura_readonly;
