-- Custom migration (#278, Norway, Sweden and Finland): a Norwegian address is written with its
-- post town (`9901 Kirkenes`, `2050 Jessheim`), a Swedish one with its postort (`621 45 Visby`,
-- `980 10 Vittangi`), a Finnish one with its post office (`99800 Ivalo`), which the sources give
-- (Brønnøysund's `poststed`, Läkemedelsverket's `Ort`, the service catalogue's `postOffice`,
-- stored as `sites.commune_label`) and which is often not the municipality the place of care is
-- listed in (Sør-Varanger, Ullensaker, Gotland, Kiruna, Inari). The site object of a Norwegian,
-- Swedish or Finnish page now carries it as `locality`, as 0033, 0041 and 0042 did for Slovenia,
-- Croatia and the Netherlands, where it is not the municipality's name: only the pages whose
-- address changes are rewritten.
--
-- The markets whose addresses name their own town are listed once, in
-- `directory.writes_own_town`; `directory.address_town` gives the town an address prints, which
-- the listings, the search results and the establishments read as the page does (they read the
-- municipality for Norway, Sweden, Finland and the Netherlands until now). Every other market's
-- payload is left byte for byte as it was (France's Ameli phones of 0045 included), so no other
-- page is rewritten; Norway's, Sweden's and Finland's pages change at their next import (release
-- tasks `278-no-reimport`, `278-se-reimport`, `278-fi-reimport`). Replacing the function (same
-- signature) takes no table lock and keeps its grants.

-- Whether a market's addresses name their own town (`sites.commune_label`: a post office, a
-- settlement, a woonplaats, a post town) rather than the municipality the place is listed in.
-- France's commune label is its commune, the post town anyway: not listed.
CREATE OR REPLACE FUNCTION directory.writes_own_town(p_country text)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
	SELECT coalesce(p_country IN ('SI', 'HR', 'NL', 'NO', 'SE', 'FI'), false)
$$;
--> statement-breakpoint

-- The town an address prints: the site's own town in those markets (its place's name when it has
-- none), else its place's name.
CREATE OR REPLACE FUNCTION directory.address_town(p_country text, p_town text, p_place text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
	SELECT CASE WHEN directory.writes_own_town(p_country)
		THEN coalesce(nullif(btrim(p_town), ''), p_place) ELSE p_place END
$$;
--> statement-breakpoint

-- Executable by the roles that read and write the pages, as `place_name_key` (0040).
REVOKE EXECUTE ON FUNCTION directory.writes_own_town(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION directory.address_town(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.writes_own_town(text) TO apercura_app, apercura_etl;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.address_town(text, text, text) TO apercura_app, apercura_etl;
--> statement-breakpoint

-- Page payload of every active practitioner (or of the given ids, or of one market), as in 0045
-- (the Ameli phones of the French sites without a registry phone), with the locality of
-- Slovenia's, Croatia's, the Netherlands', Norway's, Sweden's and Finland's sites.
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
						-- The town its address writes, which is not its municipality: a Slovenian post office
						-- (`3211 Škofja vas`), a Croatian settlement (`Veliki Zdenci`), a Dutch town
						-- (woonplaats, `3221 LM Hellevoetsluis`), always, as 0033, 0041 and 0042 wrote it; a
						-- Norwegian, Swedish or Finnish post town (`9901 Kirkenes`, `621 45 Visby`, `99800
						-- Ivalo`) where it is not the municipality's name, so a page whose address reads the
						-- same is not rewritten (Oslo, Stockholm, Helsinki). Added to those markets' pages
						-- only (`directory.writes_own_town`), so no other market's payload (or content hash)
						-- changes.
						|| CASE WHEN s.country_code IN ('SI', 'HR', 'NL')
							THEN jsonb_build_object('locality', s.commune_label)
							WHEN directory.writes_own_town(s.country_code)
								AND nullif(btrim(s.commune_label), '') IS NOT NULL
								AND s.commune_label IS DISTINCT FROM sp.name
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
