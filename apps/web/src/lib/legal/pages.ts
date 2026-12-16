import type { getFormatter } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import type { InstitutionalNamespace } from "~/lib/institutional";
import type { PublicModule } from "~/lib/public-modules";
import type { LegalFact, LegalValue } from ".";

/*
 * The institutional pages of every market (legal notice, privacy, terms, accessibility, data)
 * as data: one renderer (`components/legal-page.tsx`) draws the skeleton every page shares (the
 * cover with its draft or audit mark and the placeholder note, the trail, the page graph, the
 * sections, the facts, the links, the sources and the forms) and each market's module
 * (`./markets/<cc>.ts`) says what genuinely differs: which sections exist and in what order,
 * which facts they print, the law's authorities and their URLs, the sources and their licences.
 * The wording stays in the message catalogs, read by key in the page's namespace.
 */

/** The five institutional routes. */
export type LegalHref =
	| "/mentions-legales"
	| "/confidentialite"
	| "/conditions"
	| "/accessibilite"
	| "/donnees";

/** The five institutional pages, by what they are. */
export type LegalPageKind = "legal" | "privacy" | "terms" | "accessibility" | "data";

export const LEGAL_HREFS: Readonly<Record<LegalPageKind, LegalHref>> = {
	legal: "/mentions-legales",
	privacy: "/confidentialite",
	terms: "/conditions",
	accessibility: "/accessibilite",
	data: "/donnees",
};

/** The messages of one namespace, read by key (the namespaces differ by market). */
export interface Messages {
	(key: string, values?: Record<string, string | number | Date>): string;
	raw(key: string): unknown;
	has(key: string): boolean;
}

/** The import status a data page prints: the dates of the last import and check. */
export type LegalImportStatus = { importedAt: string; checkedAt: string } | null;

/** What a market module's functions may read while the page renders. */
export interface LegalContext {
	locale: Locale;
	/** The page's own namespace. */
	t: Messages;
	/** Another namespace (the data page's title on the terms, for instance). */
	messages(namespace: InstitutionalNamespace | "Site" | "Institutional"): Promise<Messages>;
	format: Awaited<ReturnType<typeof getFormatter>>;
	facts: Record<LegalFact, LegalValue>;
	/**
	 * The deployment's facts that decide what a page says: an HDS-certified host, whether the
	 * audience measurement is on (~/lib/audience).
	 */
	env: { hdsHost: string | null; audience: boolean };
	/** The modules switched on where the app runs; known to the pages with a copy per set of them only. */
	modules: readonly PublicModule[];
	/** The market's import status (null before the first import), read once per page. */
	status(): Promise<LegalImportStatus>;
	/** An import date (`YYYY-MM-DD`) in the locale's long form, in UTC. */
	importDate(value: string): string;
}

/**
 * A text: a key of the page's namespace, a key of another namespace, a literal (a source's
 * name, a credit line worded by its publisher), or computed while the page renders.
 */
export type TextRef =
	| string
	| { ns: InstitutionalNamespace; key: string }
	| { literal: string }
	| ((ctx: LegalContext) => string | Promise<string>);

/** A list of texts: a key whose value is an array (read raw), or texts one by one. */
export type TextsRef =
	| { raw: string }
	| TextRef[]
	| ((ctx: LegalContext) => string[] | Promise<string[]>);

/** One row of facts: its label over its value; `when` leaves it out where it is not true. */
export type FactRow = {
	when?: (ctx: LegalContext) => boolean;
	/** The language of the value, when it is not the page's (an authority's address). */
	lang?: string;
} & FactValue;

/** What a fact row prints. */
type FactValue =
	/** A `LEGAL_*` fact, or its `{{…}}` placeholder; the effective date in the long form. */
	| { label: TextRef; fact: LegalFact; email?: boolean }
	/** The publisher's VAT number, printed only where it is configured. */
	| { label: TextRef; vatId: true }
	/** A placeholder that stays until the reviewed wording replaces it. */
	| { label: TextRef; placeholder: string }
	/** The date of the accessibility statement. */
	| { label: TextRef; statementDate: true }
	/** A date of the market's import, or the words saying there was none. */
	| { label: TextRef; importDate: "importedAt" | "checkedAt"; empty: TextRef }
	/**
	 * Another date (a file's, a list's) as a `<time>`: in the long form, or worded by `format`;
	 * `null` prints `empty`.
	 */
	| {
			label: TextRef;
			date: (ctx: LegalContext) => string | null | Promise<string | null>;
			format?: (ctx: LegalContext, date: string) => string;
			empty: TextRef;
	  }
	/** A plain value; `null` prints the page's "to be completed". */
	| {
			label: TextRef;
			value:
				| Exclude<TextRef, (ctx: LegalContext) => unknown>
				| ((ctx: LegalContext) => string | null | Promise<string | null>);
	  };

/** A row of a sources table. */
export interface SourceRow {
	key: string;
	name: string;
	publisher: string;
	href: string;
	use: string;
	licence: string;
	licenceHref: string;
	/** The attribution, word for word, in the language its publisher wrote it in. */
	attribution?: { text: string; lang?: string } | null;
	/** A line under the attribution (the date of the state it credits). */
	note?: string | null;
	/** The language of the name and the publisher, when it is not the page's. */
	lang?: string;
	/** The last column: how often the source changes, or the date of the file read. */
	last: string | { date: string } | { none: string };
}

/** A source of the privacy page's list: its name, its publisher, its attribution. */
export interface SourceItem {
	id: string;
	name: string;
	publisher: string;
	url: string;
	attribution?: { text: string; lang?: string } | null;
	/** A line under the attribution (the date of the state it credits). */
	note?: string | null;
	/** The language of the name and the publisher, when it is not the page's. */
	lang?: string;
}

/** What a section prints after its paragraphs. */
export type Block =
	| { kind: "facts"; rows: FactRow[] | ((ctx: LegalContext) => FactRow[] | Promise<FactRow[]>) }
	/** A paragraph; `small` prints it in the small print. */
	| {
			kind: "paragraph";
			text: TextRef;
			lang?: string;
			small?: boolean;
			muted?: boolean;
			data?: string;
	  }
	| { kind: "paragraphs"; texts: TextsRef }
	/** A link to another institutional page, a fragment of it, on a line of its own. */
	| { kind: "link"; to: LegalHref; hash?: string; label: TextRef }
	/** A link to another site, on a line of its own unless `inline`. */
	| {
			kind: "external";
			href: string | ((ctx: LegalContext) => string);
			label: TextRef;
			inline?: boolean;
	  }
	/** A file of this site to download (an export of the data, #376), on a line of its own. */
	| { kind: "download"; href: string; label: TextRef }
	/** A heading of the section's own, with its blocks. */
	| { kind: "subsection"; id?: string; heading?: TextRef; blocks: Block[] }
	/** A bulleted list, under a heading of its own. */
	| { kind: "list"; heading?: TextRef; items: TextsRef }
	/** The sources with their publisher and attribution (privacy pages). */
	| { kind: "sourceList"; items: (ctx: LegalContext) => SourceItem[] | Promise<SourceItem[]> }
	/** The sources as a table: name and publisher, use, licence and attribution, and rhythm or date. */
	| {
			kind: "sourcesTable";
			caption: TextRef;
			columns: { source: TextRef; use: TextRef; licence: TextRef; last: TextRef };
			rows: (ctx: LegalContext) => SourceRow[] | Promise<SourceRow[]>;
	  }
	/** The small print under a sources table: a label, the attribution, a link to its licence. */
	| { kind: "sourceNote"; label: TextRef; text: TextRef; href: string; link: TextRef }
	/** The line saying nothing was imported yet, when that is so (`status.notImported`). */
	| { kind: "importStatus" }
	/** The report or removal form, under its title and its line (`<prefix>.formTitle`, `.formBody`). */
	| { kind: "form"; form: "report" | "removal"; prefix: string };

/**
 * The text of a section: a key of the page's `sections` (`{ heading, body, list }`), a key
 * whose value is such an object (read raw), or its parts one by one.
 */
export type ProseRef =
	| string
	/** The key of the page's `sections`, chosen while the page renders. */
	| ((ctx: LegalContext) => string)
	| { raw: string }
	| { heading: TextRef; body?: TextsRef; list?: TextsRef };

export interface SectionSpec {
	/** The section's anchor. */
	id: string;
	prose: ProseRef;
	blocks?: Block[];
	/** Printed only until the legal review (`LEGAL_TEXTS_REVIEWED`). */
	draftOnly?: boolean;
	/** Printed only where this holds (the audience measurement, when it is on). */
	when?: (ctx: LegalContext) => boolean;
}

export interface LegalPageSpec {
	namespace: InstitutionalNamespace;
	/**
	 * The mark over the title: the draft mark until the legal review, or the audit mark of the
	 * accessibility statements.
	 */
	mark?: "draft" | "audit";
	/** The facts whose placeholder brings the note under the lead: every fact, or these. */
	noteFacts?: "all" | LegalFact[];
	sections: SectionSpec[];
}

/** A market's five pages, and how its import status is read. */
export interface MarketLegal {
	status: () => Promise<LegalImportStatus>;
	pages: Record<LegalPageKind, LegalPageSpec>;
}
