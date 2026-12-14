import { type DutyMarketInfo, source } from "./channels";

/*
 * Cyprus. Pharmacies are on duty by rota (διημερεύοντα φαρμακεία), town by town and date by date,
 * under the orders on pharmacy opening hours (Κ.Δ.Π. 210/2022, 335/2024 and 51/2026): the Pharmacy
 * Council publishes the list by notice in the Official Gazette, compiled with the Pancyprian
 * Pharmaceutical Association, for the municipalities of the order's Annex I. The Pharmaceutical
 * Services publish each district's list and an open dataset of it; Apercura reads that rota
 * (`cy.ts`) for its live pages, and this entry is the market's hub. The night phone lines some
 * pages give are not on any official page: only the lists and 112 are printed.
 */

const PHS = source(
	"https://www.gov.cy/moh-phs/documents/diimereyonta-farmakeia/",
	"Φαρμακευτικές Υπηρεσίες, Υπουργείο Υγείας (gov.cy)",
);
const DATA_GOV_CY = source(
	"https://www.data.gov.cy/index.php/el/dataset/katalogos-diimereyonton-farmakeion",
	"Πύλη Ανοικτών Δεδομένων (data.gov.cy)",
);
const SHSO = source(
	"https://www.shso.org.cy/plirofories-gia-asthenofora/",
	"Οργανισμός Κρατικών Υπηρεσιών Υγείας (ΟΚΥπΥ)",
);

export const CY_DUTY_INFO: DutyMarketInfo = {
	country: "CY",
	systemSources: [PHS],
	channels: [
		{
			id: "cy-pharmacy-council-lists",
			kind: "web",
			key: "councilLists",
			url: PHS.url,
			sources: [PHS],
		},
		{
			id: "cy-open-data",
			kind: "web",
			key: "openData",
			url: DATA_GOV_CY.url,
			sources: [DATA_GOV_CY],
		},
		{ id: "cy-window-notice", kind: "notice", key: "windowNotice", sources: [PHS] },
	],
	areas: [],
	notes: [
		{ key: "winterHours", sources: [PHS] },
		{ key: "nightOnCall", sources: [PHS] },
		{ key: "unavailableProduct", sources: [PHS] },
	],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", detail: "ambulance", sources: [SHSO] },
	],
};
