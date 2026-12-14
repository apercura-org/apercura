/**
 * What a place's label names, when known: its market (ISO code, `FR`, `CH`), its kind of place
 * (`commune`, `department`, `region`, `arrondissement`, or `country` for a market named as a
 * place) and its official code (`63`, `VD`, `E06000046`). The place forms of each language
 * (`~/lib/place-forms`) read it to give a place its article; without it a label reads as a town's.
 */
export type PlaceRef = { country: string; kind: string; code: string };

/** The two forms of a place a language's texts write with their preposition: "in" (where) and "of". */
export type PlaceForms = { at: string; of: string };
