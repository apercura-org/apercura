-- France (#290): physiotherapists, chiropodists, speech therapists and orthoptists join the
-- default import, and the phone the Ameli directory gives for a practitioner fills in a practice
-- the registry publishes no phone for.
--
-- - `activities.ameli_phone`: the Ameli phone of the practitioner at the site's street address,
--   written by the import's strict Ameli matching (`matchAmeli`), cleared when it no longer
--   matches. Never a claim's callback number: claims read the site's registry phone. The
--   import's role may update it (column grant, as for the activity columns it owns).
-- - `stg_ameli.phone`, `stg_ameli.street`: the Ameli row's phone (E.164) and street line.
-- - `directory.street_match_key()`: the house number and the significant words of a street line,
--   without street types, articles and repetition indices, so the registry's `12 bis Avenue de la
--   Gare` and Ameli's `12B AV DE LA GARE` give the same key (`12 GARE`).
-- - `directory.practitioner_page_rows()`, as in 0042, with the Ameli phone on the site object of
--   the French pages whose site has no registry phone (`phone`, `phoneKind` `direct`,
--   `phoneSource` `ameli`). Every other page's payload is left byte for byte as it was.
--
-- New nullable columns and functions: no rewrite, no long lock. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

ALTER TABLE "directory"."activities" ADD COLUMN "ameli_phone" text;--> statement-breakpoint
ALTER TABLE "directory"."stg_ameli" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "directory"."stg_ameli" ADD COLUMN "street" text;--> statement-breakpoint

-- The import updates activities column by column (0004): it owns this one too. Nothing else is
-- widened: the app and the read-only role already read the table; `stg_ameli` is granted whole.
GRANT UPDATE (ameli_phone) ON directory.activities TO apercura_etl;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION directory.street_match_key(value text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
	SELECT nullif(btrim(regexp_replace(regexp_replace(regexp_replace(
		' ' || directory.match_key(value) || ' ',
		-- A repetition index written against the number: 12B, 12BIS.
		' ([0-9]+)[A-Z]+(?= )', ' \1', 'g'),
		-- Street types (spelled out or abbreviated), articles and repetition indices.
		' (RUE|R|AVENUE|AV|AVE|BOULEVARD|BD|BLD|BLVD|PLACE|PL|CHEMIN|CHE|CHEM|ROUTE|RTE|ALLEE|ALL|'
			|| 'IMPASSE|IMP|QUAI|COURS|CRS|SQUARE|SQ|PASSAGE|PAS|LIEU|DIT|LIEUDIT|LD|RESIDENCE|RES|'
			|| 'FAUBOURG|FG|FBG|PROMENADE|PROM|VOIE|SENTIER|SEN|HAMEAU|HAM|ESPLANADE|ESP|PARC|'
			|| 'LOTISSEMENT|LOT|CITE|MONTEE|MTE|TRAVERSE|TRA|VILLA|CARREFOUR|CAR|ROND|POINT|RPT|'
			|| 'DOMAINE|DOM|QUARTIER|QUA|GRANDE|GDE|SAINT|ST|SAINTE|STE|DE|DU|DES|LA|LE|LES|L|D|ET|'
			|| 'AUX|AU|BIS|TER|QUATER|B|T|Q)(?= )',
		' ', 'g'),
		' +', ' ', 'g')), '')
$$;
--> statement-breakpoint

-- Page payload of every active practitioner (or of the given ids, or of one market), as in 0042,
-- with the Ameli phone of the French sites that have no registry phone.
CREATE OR REPLACE FUNCTION directory.practitioner_page_rows(
	p_ids integer[] DEFAULT NULL,
	p_country text DEFAULT NULL
)
RETURNS TABLE (
	practitioner_id integer,
	country text,
	slug text,
	listing_slug text,
	department_code text,
	payload jsonb,
	indexable boolean
)
LANGUAGE sql STABLE
AS $$
	SELECT
		p.id,
		p.country,
		p.slug,
		p.listing_slug,
		pp.department_code,
		jsonb_build_object(
			'id', p.id,
			'country', p.country,
			'idScheme', p.id_scheme,
			'nationalId', p.national_id,
			'slug', p.slug,
			'civilityCode', p.civility_code,
			'titleCode', p.title_code,
			'firstName', p.first_name,
			'lastName', p.last_name,
			'professionCode', p.profession_code,
			'primarySpecialtyCode', p.primary_specialty_code,
			'listingSlug', p.listing_slug,
			'primaryPlaceId', p.primary_place_id,
			'claimStatus', p.claim_status,
			'withheld', p.withheld_at IS NOT NULL,
			'qualifications', coalesce((
				SELECT jsonb_agg(jsonb_build_object(
						'source', q.source, 'typeCode', q.type_code, 'code', q.code, 'label', q.label)
					ORDER BY q.source, q.type_code, q.code)
				FROM directory.practitioner_qualifications q
				WHERE q.practitioner_id = p.id
			), '[]'::jsonb),
			'activities', coalesce((
				SELECT jsonb_agg(jsonb_build_object(
						'id', a.id,
						'source', a.source,
						'practiceKind', a.practice_kind,
						'modeCode', a.mode_code,
						'roleCode', a.role_code,
						'sectorCode', a.sector_code,
						'isPrimary', a.is_primary,
						'site', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object(
							'id', s.id,
							'kind', s.kind,
							'name', s.name,
							'addressLine', coalesce(s.geo_address_line, s.address_line),
							'addressComplement', s.address_complement,
							'postcode', s.postcode,
							'placeId', s.place_id,
							'placeName', sp.name,
							'placeSlug', sp.slug,
							'departmentCode', sp.department_code,
							'latitude', round(ST_Y(s.location::geometry)::numeric, 6),
							'longitude', round(ST_X(s.location::geometry)::numeric, 6),
							'geoPrecision', s.geo_precision,
							'phone', s.phone,
							'phoneKind', s.phone_kind,
							'finessEt', s.finess_et,
							'establishmentName', s.finess_name,
							'establishmentSlug', s.slug
						)
						-- A Slovenian practice's post office (`3211 Škofja vas`), a Croatian practice's
						-- settlement (`Veliki Zdenci`), a Dutch place's town (woonplaats, `3221 LM
						-- Hellevoetsluis`): its address's town line, which is not its municipality. Added to
						-- Slovenia's, Croatia's and the Netherlands' pages only, so no other market's
						-- payload (or content hash) changes.
						|| CASE WHEN s.country_code IN ('SI', 'HR', 'NL')
							THEN jsonb_build_object('locality', s.commune_label)
							ELSE '{}'::jsonb END
						-- France (#290): where the registry publishes no phone for the site, the phone
						-- Ameli gives for this practitioner at the same street address, with its source.
						-- Added to those pages only, so no other page's payload (or content hash) changes.
						|| CASE WHEN s.phone IS NULL AND a.ameli_phone IS NOT NULL
							THEN jsonb_build_object('phone', a.ameli_phone, 'phoneKind', 'direct',
								'phoneSource', 'ameli')
							ELSE '{}'::jsonb END
						END)
					ORDER BY a.is_primary DESC, a.id)
				FROM directory.activities a
				LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
				LEFT JOIN directory.places sp ON sp.id = s.place_id
				WHERE a.practitioner_id = p.id AND a.removed_at IS NULL AND NOT a.hidden
			), '[]'::jsonb),
			'ameli', CASE WHEN p.ameli_matched_at IS NULL THEN NULL ELSE jsonb_build_object(
				'billingSector', p.billing_sector,
				'optam', p.optam,
				'carteVitale', p.carte_vitale,
				'apcv', p.apcv
			) END,
			'profile', CASE WHEN pr.practitioner_id IS NULL OR pr.published_at IS NULL THEN NULL
				ELSE jsonb_build_object(
					'photoKey', CASE WHEN 'photo' = ANY (pr.hidden_fields) THEN NULL ELSE pr.photo_key END,
					'headline', CASE WHEN 'headline' = ANY (pr.hidden_fields) THEN NULL ELSE pr.headline END,
					'bio', CASE WHEN 'bio' = ANY (pr.hidden_fields) THEN NULL ELSE pr.bio END,
					'languages', CASE WHEN 'languages' = ANY (pr.hidden_fields) THEN '[]'::jsonb
						ELSE to_jsonb(pr.languages) END,
					'billingSector', pr.billing_sector,
					'optam', pr.optam,
					'carteVitale', pr.carte_vitale,
					'fees', pr.fees,
					'paymentMethods', to_jsonb(pr.payment_methods),
					'accessibility', CASE WHEN 'accessibility' = ANY (pr.hidden_fields) THEN NULL
						ELSE pr.accessibility END,
					'website', CASE WHEN 'website' = ANY (pr.hidden_fields) THEN NULL ELSE pr.website END,
					'showPhone', pr.show_phone,
					'expertises', to_jsonb(pr.expertises)
				) END
		),
		p.indexable AND p.withheld_at IS NULL
	FROM directory.practitioners p
	LEFT JOIN directory.places pp ON pp.id = p.primary_place_id
	LEFT JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
	WHERE p.status = 'active' AND (p_ids IS NULL OR p.id = ANY (p_ids))
		AND (p_country IS NULL OR p.country = p_country)
$$;
