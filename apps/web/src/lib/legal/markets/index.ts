import type { MarketCountry } from "~/i18n/locales";
import type { MarketLegal } from "~/lib/legal/pages";
import { austriaLegal } from "./at";
import { belgiumLegal } from "./be";
import { switzerlandLegal } from "./ch";
import { cyprusLegal } from "./cy";
import { czechiaLegal } from "./cz";
import { germanyLegal } from "./de";
import { denmarkLegal } from "./dk";
import { estoniaLegal } from "./ee";
import { spainLegal } from "./es";
import { finlandLegal } from "./fi";
import { franceLegal } from "./fr";
import { unitedKingdomLegal } from "./gb";
import { croatiaLegal } from "./hr";
import { irelandLegal } from "./ie";
import { icelandLegal } from "./is";
import { italyLegal } from "./it";
import { lithuaniaLegal } from "./lt";
import { latviaLegal } from "./lv";
import { maltaLegal } from "./mt";
import { netherlandsLegal } from "./nl";
import { norwayLegal } from "./no";
import { polandLegal } from "./pl";
import { swedenLegal } from "./se";
import { sloveniaLegal } from "./si";
import { slovakiaLegal } from "./sk";

/**
 * Every market's institutional pages (see lib/legal/pages.ts), each written for its law: a
 * market without its module does not build.
 */
export const LEGAL_MARKETS: Readonly<Record<MarketCountry, MarketLegal>> = {
	FR: franceLegal,
	AT: austriaLegal,
	GB: unitedKingdomLegal,
	CZ: czechiaLegal,
	ES: spainLegal,
	IT: italyLegal,
	DE: germanyLegal,
	CH: switzerlandLegal,
	EE: estoniaLegal,
	PL: polandLegal,
	NO: norwayLegal,
	IE: irelandLegal,
	FI: finlandLegal,
	LT: lithuaniaLegal,
	SI: sloveniaLegal,
	CY: cyprusLegal,
	LV: latviaLegal,
	SE: swedenLegal,
	MT: maltaLegal,
	HR: croatiaLegal,
	NL: netherlandsLegal,
	BE: belgiumLegal,
	DK: denmarkLegal,
	SK: slovakiaLegal,
	IS: icelandLegal,
};
