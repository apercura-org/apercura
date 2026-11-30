-- Custom migration (#221, after #214's 0039): the other names a place goes by, which "Où ?"
-- finds it by.
--
-- A place is found by its own name (`places_name_norm_idx`, 0037). People also type the other
-- official language's name of a municipality (Vasa, Helsingfors, Åbo), a locality inside a town
-- or a municipality (Tallaght in Dublin, Visby in Gotland, Ivalo in Inari), an exonym
-- (Famagusta) or a name in Cyrillic letters (Нарва, Рига, Вильнюс). `directory.place_names`
-- holds them, one row per name, written by the source that gives it (`source`): the Irish
-- places import (its gazetteer's localities, kept until now in `place_lookup.aliases` for the
-- import's matching only), the Finnish places import (Statistics Finland's Swedish names) and
-- `etl:place-names` (GeoNames, CC BY 4.0). Each source replaces its own rows only, so no places
-- import removes another source's names.
--
-- Names are matched by `place_name_key()`: `text_norm()` (0007, 0034) after Cyrillic letters
-- are written in Latin ones, so a Cyrillic name has a key (`text_norm('Нарва')` is ''). The
-- places' own names keep `text_norm()`: their index (0037) is untouched.
--
-- Backfill: the Irish towns' other names already in `place_lookup.aliases` are copied (a few
-- thousand rows, one INSERT), so Tallaght and Ballincollig are found without a new import. The
-- other sources' rows come with their next import. Safe on a live database: a new table, its
-- indexes and two new functions; nothing existing changes. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

-- Russian, Ukrainian and Belarusian Cyrillic letters in Latin ones (a simple transliteration, for
-- matching only: `Нарва` → `Narva`, `Рига` → `Riga`, `Вильнюс` → `Vilnyus`). Uppercase letters
-- are lowered here, whatever the database's locale.
CREATE OR REPLACE FUNCTION directory.cyrillic_latin(value text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
	SELECT translate(
		replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
			translate(value,
				'АБВГҐДЕЁЄЖЗИІЇЙКЛМНОПРСТУЎФХЦЧШЩЪЫЬЭЮЯ',
				'абвгґдеёєжзиіїйклмнопрстуўфхцчшщъыьэюя'),
			'щ', 'shch'), 'ж', 'zh'), 'х', 'kh'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'),
			'ю', 'yu'), 'я', 'ya'), 'є', 'ye'), 'ї', 'yi'), 'ё', 'yo'),
		'абвгґдезиійклмнопрстуўфыэъь',
		'abvggdeziiiklmnoprstuufye')
$$;
--> statement-breakpoint

-- How a place name is matched: `text_norm()` of its Latin form. Equal to `text_norm()` for a
-- name in Latin or Greek letters.
CREATE OR REPLACE FUNCTION directory.place_name_key(value text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
	SELECT directory.text_norm(directory.cyrillic_latin(value))
$$;
--> statement-breakpoint

-- As text_norm() (0007): executable by the roles that search and write places, not by PUBLIC.
REVOKE EXECUTE ON FUNCTION directory.cyrillic_latin(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION directory.place_name_key(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.cyrillic_latin(text) TO apercura_app, apercura_etl;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.place_name_key(text) TO apercura_app, apercura_etl;
--> statement-breakpoint

CREATE TABLE "directory"."place_names" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "directory"."place_names_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"place_id" integer NOT NULL,
	"country" text NOT NULL,
	"name" text NOT NULL,
	"name_key" text GENERATED ALWAYS AS (directory.place_name_key(name)) STORED NOT NULL,
	"source" text NOT NULL,
	"lang" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "directory"."place_names" ADD CONSTRAINT "place_names_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "place_names_uq" ON "directory"."place_names" USING btree ("place_id","source","name");--> statement-breakpoint
-- The search page's lookup: one probe for a name in one or several markets.
CREATE INDEX "place_names_key_idx" ON "directory"."place_names" USING btree ("country","name_key");--> statement-breakpoint
CREATE INDEX "place_names_source_idx" ON "directory"."place_names" USING btree ("country","source");--> statement-breakpoint
-- The suggestions' lookup (`<%`), as `places_name_trgm_idx` (0007) for the places' own names.
CREATE INDEX "place_names_key_trgm_idx" ON "directory"."place_names" USING gin ("name_key" gin_trgm_ops);
--> statement-breakpoint

REVOKE ALL ON directory.place_names FROM apercura_app;--> statement-breakpoint
GRANT SELECT ON directory.place_names TO apercura_app, apercura_readonly;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON directory.place_names TO apercura_etl;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE directory.place_names_id_seq TO apercura_etl;
--> statement-breakpoint

-- The Irish towns' other names (`etl:places --country ie` writes them here from now on).
INSERT INTO directory.place_names (place_id, country, name, source)
SELECT DISTINCT l.place_id, 'IE', a.name, 'ie-places'
FROM directory.place_lookup l
JOIN directory.places p ON p.id = l.place_id AND p.kind = 'commune'
CROSS JOIN LATERAL unnest(l.aliases) AS a (name)
WHERE l.country = 'IE' AND directory.place_name_key(a.name) <> ''
	AND directory.text_norm(a.name) <> directory.text_norm(p.name)
ON CONFLICT DO NOTHING;
--> statement-breakpoint

RESET lock_timeout;
