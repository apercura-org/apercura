-- Custom migration (#345): the import refreshes the planner statistics of the directory tables it
-- writes through this function, not with its own ANALYZE.
--
-- Every import ANALYZEs the tables it has just written inside its transaction, because autovacuum
-- cannot see a transaction's rows and, without statistics, the planner picks plans that never
-- finish at national scale (#90). But ANALYZE needs ownership or MAINTAIN, and 0004 gives
-- `apercura_etl` MAINTAIN on the staging tables and taxonomy mirrors only: in production, where
-- the imports run as that role, PostgreSQL skipped practitioners, activities, sites,
-- practitioner_qualifications, places and the read models with a mere warning ("permission
-- denied to analyze ..., skipping it"), which the import discarded. CI and the integration tests
-- import as the superuser, which hid it.
--
-- MAINTAIN on these tables would also let the import VACUUM FULL, CLUSTER, REINDEX and LOCK them in
-- ACCESS EXCLUSIVE mode, practitioners and activities included, where its column-level grants
-- allow none of it today. So the role gets this function instead: it runs as its owner, only
-- ANALYZE, only on a fixed list of directory tables, and fails rather than skip a table.
CREATE OR REPLACE FUNCTION directory.analyze_import_tables(p_tables text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_allowed CONSTANT text[] := ARRAY[
		'directory.practitioners',
		'directory.activities',
		'directory.sites',
		'directory.practitioner_qualifications',
		'directory.places',
		'directory.taxonomy_listing_slugs',
		'directory.taxonomy_ameli_specialties',
		'directory.practitioner_pages',
		'directory.landing_pages',
		'directory.search_docs',
		'directory.invalidation_outbox'
	];
	v_table text;
	v_targets text[] := ARRAY[]::text[];
BEGIN
	FOREACH v_table IN ARRAY coalesce(p_tables, ARRAY[]::text[]) LOOP
		IF v_table IS NULL OR NOT (v_table = ANY (v_allowed)) THEN
			RAISE EXCEPTION 'analyze_import_tables: % is not a table the import analyzes',
				coalesce(v_table, 'NULL')
				USING ERRCODE = 'insufficient_privilege';
		END IF;
		-- ANALYZE only warns and skips a table its user may not analyze: fail instead.
		IF NOT has_table_privilege(v_table, 'MAINTAIN') THEN
			RAISE EXCEPTION 'analyze_import_tables: % may not analyze %', current_user, v_table
				USING ERRCODE = 'insufficient_privilege';
		END IF;
		v_targets := v_targets || format('directory.%I', substring(v_table FROM 11));
	END LOOP;
	IF cardinality(v_targets) > 0 THEN
		EXECUTE 'ANALYZE ' || array_to_string(v_targets, ', ');
	END IF;
END
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION directory.analyze_import_tables(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.analyze_import_tables(text[]) TO apercura_etl;
