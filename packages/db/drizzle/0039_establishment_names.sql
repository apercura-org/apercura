-- Custom migration (#214, after #225's 0038): establishments found by either of their names.
--
-- An establishment is printed under its FINESS name (`finess_name`, "Hôpital Lariboisière
-- AP-HP") and registered in the directory under the name its practitioners' records give
-- (`name`, "GH Saint-Louis Lariboisière Fernand-Widal - Site Lariboisière"): the search matches
-- both, as one normalised text (`site_name_norm`), and its trigram index replaces the one on
-- `name` alone (0035), for the same rows (the sites with a public page). The search documents
-- (`search_docs.name_norm`, rebuilt by refresh_search_docs(), 0036) are left as they are.

-- The names of a site as one normalised text: its FINESS name, then its own when it differs.
CREATE OR REPLACE FUNCTION directory.site_name_norm(finess_name text, name text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
	SELECT CASE
		WHEN finess_name IS NULL OR directory.text_norm(finess_name) = directory.text_norm(name)
			THEN coalesce(directory.text_norm(name), '')
		WHEN name IS NULL THEN directory.text_norm(finess_name)
		ELSE directory.text_norm(finess_name) || ' ' || directory.text_norm(name)
	END
$$;
--> statement-breakpoint

-- As text_norm() (0007): executable by the roles that search and write sites, not by PUBLIC.
REVOKE EXECUTE ON FUNCTION directory.site_name_norm(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.site_name_norm(text, text) TO apercura_app, apercura_etl;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS sites_name_norm_trgm_idx ON directory.sites
	USING gin (directory.site_name_norm(finess_name, name) gin_trgm_ops)
	WHERE slug IS NOT NULL AND removed_at IS NULL;
--> statement-breakpoint

DROP INDEX IF EXISTS directory.sites_name_trgm_idx;
