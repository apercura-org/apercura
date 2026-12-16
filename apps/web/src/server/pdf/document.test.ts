import { describe, expect, it } from "vitest";
import { pdfText } from "~/test/pdf-text";
import { type PdfMeta, type PdfWriter, renderPdf } from "./document";

const META: PdfMeta = {
	title: "Relevé d’honoraires",
	lang: "fr-FR",
	date: new Date("2026-12-01T00:00:00Z"),
	reference: "Réf. 42",
	pageLabel: (page, pages) => `Page ${page} sur ${pages}`,
};

const rows = Array.from({ length: 60 }, (_, index) => [`Jour ${index + 1}`, "1 234,56 €"]);

function sample(pdf: PdfWriter) {
	pdf.heading("Relevé d’honoraires");
	pdf.paragraph("Période du 1er au 30 novembre, « œuvre » à 12 € près…");
	pdf.heading("Les parties", 2);
	pdf.facts([{ label: "Remplaçante", value: "Zoë Łukasz-Ångström" }]);
	pdf.list(["Premier point", "Second point"]);
	pdf.list(["Première étape"], { ordered: true });
	pdf.table({
		summary: "Montants par jour",
		columns: [
			{ header: "Jour", width: 2 },
			{ header: "Honoraires", width: 1, align: "right" },
		],
		rows,
		total: ["Total", "74 073,60 €"],
	});
}

/** Tags of the structure tree, in the order the elements were made. */
const tags = (file: Buffer) =>
	[...file.toString("latin1").matchAll(/\/S \/([A-Z][A-Za-z0-9]*)\n/g)].map(([, tag]) => tag);

describe("renderPdf", () => {
	it("writes real text, in reading order, with the accents of French and of names", async () => {
		const text = pdfText(await renderPdf(META, sample));
		expect(text.split("\n").slice(0, 13)).toEqual([
			"Relevé d’honoraires",
			"Période du 1er au 30 novembre, « œuvre » à 12 € près…",
			"Les parties",
			"Remplaçante",
			"Zoë Łukasz-Ångström",
			"•",
			"Premier point",
			"•",
			"Second point",
			"1.",
			"Première étape",
			"Jour",
			"Honoraires",
		]);
	});

	it("numbers the pages, repeats a table's headers and never loses a row", async () => {
		const lines = pdfText(await renderPdf(META, sample)).split("\n");
		const pages = lines.filter((line) => line.startsWith("Page "));
		expect(pages).toEqual(pages.map((_, index) => `Page ${index + 1} sur ${pages.length}`));
		expect(pages.length).toBeGreaterThan(1);
		expect(lines.filter((line) => line === "Réf. 42")).toHaveLength(pages.length);
		expect(lines.filter((line) => line === "Honoraires")).toHaveLength(pages.length);
		expect(lines.filter((line) => /^Jour \d/.test(line))).toEqual(rows.map(([day]) => day));
	});

	it("gives the same bytes for the same content, whatever the day and the time zone", async () => {
		const first = await renderPdf(META, sample);
		const zone = process.env.TZ;
		process.env.TZ = "Pacific/Auckland";
		try {
			expect((await renderPdf(META, sample)).equals(first)).toBe(true);
		} finally {
			if (zone === undefined) delete process.env.TZ;
			else process.env.TZ = zone;
		}
		const later = await renderPdf({ ...META, date: new Date("2026-12-02T00:00:00Z") }, sample);
		expect(later.equals(first)).toBe(false);
	});

	it("is tagged, with its language, its title and the headers of its table", async () => {
		const file = await renderPdf(META, (pdf) => {
			pdf.heading("Titre");
			pdf.heading("Partie", 2);
			pdf.paragraph("Texte");
			pdf.facts([{ label: "Nom", value: "Valeur" }]);
			pdf.table({
				summary: "Montants",
				columns: [
					{ header: "Jour", width: 1 },
					{ header: "Montant", width: 1 },
				],
				rows: [["1", "2"]],
				total: ["Total", "2"],
			});
		});
		expect(tags(file)).toEqual(
			expect.arrayContaining(["Document", "H1", "H2", "P", "L", "LI", "Lbl", "LBody", "Table"]),
		);
		const source = file.toString("latin1");
		expect(source.startsWith("%PDF-1.7")).toBe(true);
		expect(source).toContain("/Lang (fr-FR)");
		expect(source).toContain("/Marked true");
		expect(source).toContain("/DisplayDocTitle true");
		expect(source).toContain("<pdfuaid:part>1</pdfuaid:part>");
		expect(source.match(/\/Scope \/Column/g)).toHaveLength(2);
		expect(source.match(/\/Scope \/Row/g)).toHaveLength(2);
		// No font of the reader's own: both weights are embedded.
		expect(source.match(/\/FontFile2 /g)).toHaveLength(2);
		expect(source).not.toContain("Helvetica");
	});

	it("prints what its fonts cannot draw as a question mark, and control characters as spaces", async () => {
		const text = pdfText(
			await renderPdf(META, (pdf) => {
				pdf.heading("Cabinet 😀 Exemple\u0000\u0007fin");
				// A combining accent is composed first.
				pdf.paragraph("café");
			}),
		);
		expect(text).toContain("Cabinet ? Exemple fin\ncafé");
	});

	it("carries a long paragraph over to the next page", async () => {
		const text = pdfText(
			await renderPdf(META, (pdf) => {
				pdf.heading("Titre");
				pdf.paragraph("mot ".repeat(3000));
			}),
		);
		expect(text.match(/mot/g)).toHaveLength(3000);
		expect(text).toContain("Page 2 sur ");
	});
});
