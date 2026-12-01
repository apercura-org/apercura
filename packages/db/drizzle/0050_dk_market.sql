-- Custom migration (#295, Denmark): a Danish address is written with its postal district
-- (`8800 Viborg`, `8000 Aarhus C`, `2900 Hellerup`), which the Medicines Agency's list gives
-- after the postcode (stored as `sites.commune_label`) and which is often not the municipality
-- the pharmacy is listed in (Hellerup lies in Gentofte, Hammershøj's district is Tjele, in
-- Viborg). Denmark joins the markets whose addresses name their own town, so its pages carry the
-- postal district as `locality` where it is not the municipality's name, and the listings, the
-- search results and the establishments print the same town, as 0049 did for Norway, Sweden and
-- Finland.
--
-- Only `directory.writes_own_town` changes: `practitioner_page_rows` and `address_town` read it
-- (0049), so no other function is replaced, and no other market's payload (or content hash)
-- changes. Denmark has no page before its first import. Replacing the function (same signature)
-- takes no table lock and keeps its grants.
CREATE OR REPLACE FUNCTION directory.writes_own_town(p_country text)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
	SELECT coalesce(p_country IN ('SI', 'HR', 'NL', 'NO', 'SE', 'FI', 'DK'), false)
$$;
