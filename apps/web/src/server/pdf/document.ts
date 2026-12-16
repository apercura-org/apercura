import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { PDF_FONT_FILES, type PdfFontWeight } from "./font-files";

/*
 * Small PDF documents: A4 pages of headings, paragraphs, lists, facts and simple tables, with page
 * numbers. `renderPdf(meta, (pdf) => { pdf.heading(…); pdf.paragraph(…); … })`.
 *
 * - Accessible: real text, tagged in reading order (PDF/UA-1, ISO 14289-1), with the language and
 *   the title set. A document opens with a level 1 heading and skips no level, as a page does.
 * - Deterministic: the same calls give the same bytes, so a hash of them can be checked. The date
 *   comes from the caller, pdfkit derives the file's id from it, and nothing is compressed (the
 *   output would otherwise depend on the zlib of the Node.js that runs). Another version of
 *   pdfkit or of the fonts may change the bytes: store a document whose hash matters.
 * - A route that calls this must be listed in next.config.ts (`outputFileTracingIncludes`), which
 *   ships it the fonts.
 */

export interface PdfMeta {
	title: string;
	/** Language of the text (BCP 47), e.g. `fr-FR`. */
	lang: string;
	/** The document's own date, written as its creation date. Never the current time. */
	date: Date;
	author?: string;
	/** Printed at the bottom left of every page: a reference, a version. */
	reference?: string;
	/** Printed at the bottom right of every page. */
	pageLabel: (page: number, pages: number) => string;
}

export interface PdfFact {
	label: string;
	value: string;
}

export interface PdfColumn {
	header: string;
	/** Share of the width, relative to the other columns. */
	width: number;
	align?: "left" | "right";
}

export interface PdfTable {
	/** What the table holds, for assistive technology; print it as a heading if it must be seen. */
	summary: string;
	columns: readonly PdfColumn[];
	/** One text per column. The first cell is the header of its row. */
	rows: readonly (readonly string[])[];
	/** A last row set apart, such as a total. */
	total?: readonly string[];
}

export interface PdfWriter {
	/** A title; kept on the page of what follows it. */
	heading(text: string, level?: 1 | 2 | 3): void;
	paragraph(text: string, options?: { strong?: boolean; muted?: boolean; large?: boolean }): void;
	/**
	 * The addressee of a letter, one line each, where the window of a French envelope shows it once
	 * the sheet is folded in three; what follows starts below. Near the top of a page only.
	 */
	postalAddress(lines: readonly string[]): void;
	list(items: readonly string[], options?: { ordered?: boolean }): void;
	/** Labels and their values, side by side. */
	facts(facts: readonly PdfFact[]): void;
	/** Rows are never cut by a page; the headers are printed again on each one. */
	table(table: PdfTable): void;
	/** Goes on at the top of a new page. */
	pageBreak(): void;
	/** The same, unless this many points are left: what comes next is then not cut by a page. */
	reserve(points: number): void;
}

const MARGIN = 56;
const SIZE = { body: 10, large: 22, 1: 18, 2: 12.5, 3: 10.5, footer: 8 } as const;
const GAP = { line: 3, block: 8, item: 4, cell: 5 } as const;
/**
 * The window of a French DL envelope (110 x 220 mm) is 35 x 100 mm, 20 mm from its right and bottom
 * edges. A sheet folded in three slides by 11 mm in it: the window shows from 44 to 79 mm of the
 * sheet, or from 55 to 90. An address centred on 67 mm is whole either way up to 24 mm high, and
 * what follows, below 91 mm, never shows.
 */
const ADDRESS = { left: 297, top: 130, middle: 190, bottom: 260 } as const;
const INK = "#1a1a1a";
const MUTED = "#555555";
const RULE = "#b3b3b3";

const PDF_UA_1 = `<rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">
	<pdfuaid:part>1</pdfuaid:part>
</rdf:Description>`;

async function fonts(): Promise<Record<PdfFontWeight, Buffer>> {
	// Not traced from here (that would pull in the whole app): next.config.ts includes the files.
	const read = (weight: PdfFontWeight) =>
		readFile(/*turbopackIgnore: true*/ join(process.cwd(), PDF_FONT_FILES[weight]));
	const [regular, strong] = await Promise.all([read("regular"), read("strong")]);
	return { regular, strong };
}

export async function renderPdf(
	meta: PdfMeta,
	write: (pdf: PdfWriter) => void,
): Promise<Buffer<ArrayBuffer>> {
	const files = await fonts();
	const doc = new PDFDocument({
		size: "A4",
		margin: MARGIN,
		pdfVersion: "1.7",
		compress: false,
		bufferPages: true,
		tagged: true,
		lang: meta.lang,
		displayTitle: true,
		// A buffer works (the types only know paths) and spares pdfkit its built-in Helvetica, whose
		// metrics are files the standalone build does not ship.
		font: files.regular as unknown as string,
		info: {
			Title: meta.title,
			...(meta.author ? { Author: meta.author } : {}),
			Producer: "Apercura",
			Creator: "Apercura",
			CreationDate: meta.date,
		},
	});
	const chunks: Buffer[] = [];
	const bytes = new Promise<Buffer<ArrayBuffer>>((resolve, reject) => {
		doc.on("data", (chunk: Buffer) => chunks.push(chunk));
		doc.on("end", () => resolve(Buffer.concat(chunks)));
		doc.on("error", reject);
	});
	// Says the file follows PDF/UA-1. pdfkit's own option for it also writes a list of glyphs
	// (CIDSet) that the standard makes optional and that does not match the embedded font.
	doc.appendXML(PDF_UA_1);
	doc.registerFont("regular", files.regular);
	doc.registerFont("strong", files.strong);

	const root = doc.struct("Document");
	doc.addStructure(root);
	write(writerOf(doc, root));
	root.end();
	footers(doc, meta);
	doc.end();
	return bytes;
}

type Doc = PDFKit.PDFDocument;
type Element = PDFKit.PDFStructureElement;

/** The text as the fonts can draw it: composed accents, no control character, no missing glyph. */
function printable(doc: Doc, text: string): string {
	const { font } = (
		doc as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } }
	)._font;
	return [...text.normalize("NFC").replace(/\p{Cc}+/gu, " ")]
		.map((char) => (font.hasGlyphForCodePoint(char.codePointAt(0) ?? 0) ? char : "?"))
		.join("");
}

function writerOf(doc: Doc, root: Element): PdfWriter {
	const left = MARGIN;
	const width = doc.page.width - 2 * MARGIN;
	const bottom = doc.page.height - MARGIN;

	const style = (options: { strong?: boolean; muted?: boolean; size?: number }) => {
		doc
			.font(options.strong ? "strong" : "regular")
			.fontSize(options.size ?? SIZE.body)
			.fillColor(options.muted ? MUTED : INK);
	};
	const height = (text: string, inWidth: number) =>
		doc.heightOfString(printable(doc, text), { width: inWidth, lineGap: GAP.line });
	const draw = (
		text: string,
		x: number,
		y: number,
		inWidth: number,
		align: "left" | "right" = "left",
	) => {
		doc.text(printable(doc, text), x, y, {
			width: inWidth,
			align,
			lineGap: GAP.line,
			// Figures of one width, so that amounts line up.
			features: ["tnum"],
		});
	};
	/** Starts a new page unless `needed` points are left, or the page is still empty. */
	const room = (needed: number) => {
		if (doc.y + needed > bottom && doc.y > MARGIN) doc.continueOnNewPage();
	};
	const rule = () => {
		doc.markContent("Artifact", { type: "Layout" });
		doc
			.moveTo(left, doc.y)
			.lineTo(left + width, doc.y)
			.lineWidth(0.5)
			.stroke(RULE);
		doc.endMarkedContent();
	};
	const child = (parent: Element, tag: string, options: object = {}) => {
		const element = doc.struct(tag, options);
		parent.add(element);
		return element;
	};
	/** One tagged block of text, at the current height. */
	const block = (tag: string, text: string) => {
		const element = child(root, tag);
		element.add(() => draw(text, left, doc.y, width));
		element.end();
	};

	/** Two texts side by side (a bullet and its item, a label and its value). */
	const pair = (
		list: Element,
		first: { text: string; width: number; muted?: boolean },
		second: string,
	) => {
		style({});
		const rest = width - first.width;
		const tall = Math.max(height(first.text, first.width - GAP.cell), height(second, rest));
		room(tall);
		const top = doc.y;
		const item = child(list, "LI");
		const label = child(item, "Lbl");
		style({ muted: first.muted });
		label.add(() => draw(first.text, left, top, first.width - GAP.cell));
		const body = child(item, "LBody");
		style({});
		body.add(() => draw(second, left + first.width, top, rest));
		item.end();
		doc.y = top + tall + GAP.item;
	};

	return {
		heading(text, level = 1) {
			style({ strong: true, size: SIZE[level] });
			const own = height(text, width);
			if (doc.y > MARGIN) doc.y += level === 1 ? GAP.block : GAP.block * 1.5;
			room(own + 4 * SIZE.body);
			block(`H${level}`, text);
			doc.y += level === 1 ? GAP.block : GAP.item;
		},
		paragraph(text, { large = false, ...options } = {}) {
			style({ ...options, ...(large ? { size: SIZE.large } : {}) });
			// Two lines at least before the page ends: pdfkit carries the rest of the paragraph over.
			room(Math.min(height(text, width), 2 * (SIZE.body + GAP.line)));
			block("P", text);
			doc.y += GAP.block;
		},
		postalAddress(lines) {
			style({});
			const inWidth = left + width - ADDRESS.left;
			const tall = lines.reduce((sum, line) => sum + height(line, inWidth), 0);
			doc.y = Math.max(doc.y, ADDRESS.top, ADDRESS.middle - tall / 2);
			for (const line of lines) {
				const top = doc.y;
				const element = child(root, "P");
				element.add(() => draw(line, ADDRESS.left, top, inWidth));
				element.end();
				doc.y = top + height(line, inWidth);
			}
			doc.y = Math.max(doc.y + GAP.block, ADDRESS.bottom);
		},
		list(items, { ordered = false } = {}) {
			const list = child(root, "L");
			for (const [index, item] of items.entries()) {
				pair(list, { text: ordered ? `${index + 1}.` : "•", width: 18 }, item);
			}
			list.end();
			doc.y += GAP.item;
		},
		facts(facts) {
			const list = child(root, "L");
			for (const { label, value } of facts) {
				pair(list, { text: label, width: width * 0.38, muted: true }, value);
			}
			list.end();
			doc.y += GAP.item;
		},
		table({ summary, columns, rows, total }) {
			const sum = columns.reduce((all, column) => all + column.width, 0);
			let x = left;
			const boxes = columns.map(({ width: share, align }) => {
				const box = { x, width: (share / sum) * width, align };
				x += box.width;
				return box;
			});
			const inner = (box: { width: number }) => box.width - GAP.cell;
			const rowHeight = (cells: readonly string[]) =>
				Math.max(...boxes.map((box, index) => height(cells[index] ?? "", inner(box))));
			/** Draws one cell; a right-aligned one ends on its column's edge. */
			const cell = (text: string, index: number, top: number) => {
				const box = boxes[index];
				if (!box) return;
				draw(text, box.align === "right" ? box.x + GAP.cell : box.x, top, inner(box), box.align);
			};
			const headers = columns.map((column) => column.header);
			style({ strong: true });
			const headerHeight = rowHeight(headers) + 2 * GAP.item;

			const table = child(root, "Table", { title: summary });
			const row = (
				section: Element,
				cells: readonly string[],
				options: { strong?: boolean; header?: boolean },
			) => {
				style(options);
				const tall = rowHeight(cells);
				const top = doc.y + GAP.item;
				const line = child(section, "TR");
				for (const index of columns.keys()) {
					const scope = options.header ? "Column" : index === 0 ? "Row" : null;
					const element = child(line, scope ? "TH" : "TD", scope ? { scope } : {});
					element.add(() => cell(cells[index] ?? "", index, top));
				}
				line.end();
				doc.y = top + tall + GAP.item;
				rule();
			};

			// The headers with their first row at least.
			style({});
			room(headerHeight + rowHeight(rows[0] ?? headers) + 2 * GAP.item);
			const head = child(table, "THead");
			row(head, headers, { strong: true, header: true });
			head.end();
			/** The headers again on a new page, for the eye only: they are tagged once. */
			const repeat = () => {
				doc.continueOnNewPage();
				style({ strong: true });
				const top = doc.y + GAP.item;
				doc.markContent("Artifact", { type: "Pagination" });
				for (const [index, header] of headers.entries()) cell(header, index, top);
				doc.endMarkedContent();
				doc.y = top + headerHeight - GAP.item;
				rule();
			};
			const body = child(table, "TBody");
			for (const cells of rows) {
				style({});
				if (doc.y + rowHeight(cells) + 2 * GAP.item > bottom) repeat();
				row(body, cells, {});
			}
			body.end();
			if (total) {
				style({ strong: true });
				if (doc.y + rowHeight(total) + 2 * GAP.item > bottom) repeat();
				const foot = child(table, "TFoot");
				row(foot, total, { strong: true });
				foot.end();
			}
			table.end();
			doc.y += GAP.block;
		},
		pageBreak() {
			doc.continueOnNewPage();
		},
		reserve: room,
	};
}

/** The reference and the page number, once the number of pages is known. */
function footers(doc: Doc, meta: PdfMeta) {
	const { start, count } = doc.bufferedPageRange();
	for (let page = start; page < start + count; page += 1) {
		doc.switchToPage(page);
		// Below the bottom margin: without this, pdfkit would start a page for it.
		doc.page.margins.bottom = 0;
		doc.font("regular").fontSize(SIZE.footer).fillColor(MUTED);
		const y = doc.page.height - MARGIN + 18;
		const width = doc.page.width - 2 * MARGIN;
		doc.markContent("Artifact", { type: "Pagination" });
		const line = (text: string, align: "left" | "right") =>
			doc.text(printable(doc, text), MARGIN, y, { width, align, lineBreak: false });
		if (meta.reference) line(meta.reference, "left");
		line(meta.pageLabel(page - start + 1, count), "right");
		doc.endMarkedContent();
	}
}
