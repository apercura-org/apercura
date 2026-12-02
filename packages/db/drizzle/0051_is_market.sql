-- Custom migration (#294, Iceland): an Icelandic address is written with its post town
-- (`600 Akureyri`, `640 Húsavík`, `225 Álftanes`), which the Medicines Agency's lists give after
-- the postcode (stored as `sites.commune_label`, in the nominative) and which is often not the
-- municipality the place is listed in (Húsavík lies in Norðurþing, Selfoss in Árborg,
-- Egilsstaðir in Múlaþing). Iceland joins the markets whose addresses name their own town, so
-- its pages carry the post town as `locality` where it is not the municipality's name, and the
-- listings, the search results and the establishments print the same town, as 0049 did for
-- Norway, Sweden and Finland and 0050 for Denmark.
--
-- Only `directory.writes_own_town` changes, from its latest version (0050), every market it
-- named kept: `practitioner_page_rows` and `address_town` read it (0049), so no other function
-- is replaced, and no other market's payload (or content hash) changes. Iceland has no page
-- before its first import. Replacing the function (same signature) takes no table lock and keeps
-- its grants.
CREATE OR REPLACE FUNCTION directory.writes_own_town(p_country text)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
	SELECT coalesce(p_country IN ('SI', 'HR', 'NL', 'NO', 'SE', 'FI', 'DK', 'IS'), false)
$$;
