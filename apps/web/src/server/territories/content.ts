import type { territoryDrafts } from "@apercura/db/schema";

export type TerritoryDraftRow = typeof territoryDrafts.$inferSelect;

export type TerritoryTexts = Pick<
	TerritoryDraftRow,
	"introduction" | "logoKey" | "website" | "contactName" | "contactEmail" | "contactPhone"
>;

/** The columns a territory writes, as the page and the draft both hold them. */
export const contentOf = (row: TerritoryTexts): TerritoryTexts => ({
	introduction: row.introduction,
	logoKey: row.logoKey,
	website: row.website,
	contactName: row.contactName,
	contactEmail: row.contactEmail,
	contactPhone: row.contactPhone,
});
