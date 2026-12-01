/**
 * Swiss hospitals and clinics closed since the year of the FOPH's figures the import reads (2023;
 * `src/closures.ts`, docs/data-import.md, "Closures"), or that stopped all inpatient care (an
 * outpatient centre on the site is not a hospital): their pages are removed at the next run, and
 * a canton's list that gives the same site gives it no page either.
 *
 * Each entry is keyed by its site's key in the FOPH's figures (the end of its page's URL), holds
 * the name the figures give the site, and cites the public statement of its closure: the
 * operator's where there is one, else a reputable report. No public list of Swiss closures
 * exists; these were found one by one and the list is not complete. Add an entry with a source
 * and the day the closure took effect, never before. Left out on purpose, checked on 1 December
 * 2026: closures announced for later (Klinik Walenstadtberg, 2029) or not confirmed (the eHnv's
 * site in Chamblon, HFR Meyriez-Murten's inpatient unit). An entry the run reports as absent (the
 * figures no longer have the site) can go.
 */
import type { Closure } from "../../closures";

export const CH_CLOSURES: readonly Closure[] = [
	{
		idScheme: "CH-BAG",
		nationalId: "407753776",
		name: "Bürgenstock Hotels AG Waldhotel Health & Medical Excellence Rehabilitationsklinik",
		town: "Obbürgen",
		closedOn: "2024-12-31",
		source:
			"https://www.srf.ch/news/schweiz/buergenstock-resort-rehaklinik-im-luxus-resort-schliesst-definitiv",
		corroboration:
			"https://www.tele1.ch/nachrichten/rehaklinik-auf-dem-buergenstock-schliesst-definitiv-159570239",
		note: "The rehabilitation clinic closed for good; the resort's outpatient centre is another page.",
	},
	{
		idScheme: "CH-BAG",
		nationalId: "288014332",
		name: "Hirslanden Klinik Am Rosenberg AG – Heiden",
		town: "Heiden",
		closedOn: "2025-09-30",
		source:
			"https://www.hirslanden.ch/de/corporate/medien-und-news/medienmitteilungen-und-news/gesundheitscampus-st-gallen.html",
		corroboration:
			"https://www.20min.ch/story/heiden-ar-hirslanden-schliesst-klinik-150-angestellte-betroffen-103312561",
		note: "Operations ended by the end of September 2025; orthopaedics moved to Klinik Stephanshorn.",
	},
	{
		idScheme: "CH-BAG",
		nationalId: "845169481",
		name: "Spital Altstätten",
		town: "Altstätten",
		closedOn: "2026-06-30",
		source:
			"https://www.h-och.ch/ueber-uns/news/inbetriebnahme-ambi-altstaetten-am-1-juli-2026-2026-06-23/",
		corroboration:
			"https://www.blick.ch/schweiz/ostschweiz/st-gallen/gesundheit-das-spital-altstaetten-sg-schliesst-bereits-ende-juni-2026-id21347255.html",
		note: "Inpatient care and the emergency department ended; an outpatient centre opened on 1 July 2026.",
	},
	{
		idScheme: "CH-BAG",
		nationalId: "875220118",
		name: "Privatklinik Lindberg",
		town: "Winterthur",
		closedOn: "2026-06-30",
		source:
			"https://www.swissinfo.ch/ger/swiss-medical-network-schliesst-winterthurer-privatklinik-lindberg/91369046",
		corroboration: "https://gzw.ch/de/praxis/",
		note: "Swiss Medical Network closed the clinic at the end of June 2026.",
	},
];
