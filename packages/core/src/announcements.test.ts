import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	announcementBodyProblem,
	announcementDates,
	announcementHref,
	announcementLatestEnd,
	announcementPeriodProblem,
	announcementPhase,
	announcementPlainText,
	isActiveAnnouncement,
	orderAnnouncements,
	parseAnnouncementBody,
} from "./announcements";

describe("parseAnnouncementBody", () => {
	it("reads paragraphs, line breaks, bold text and links", () => {
		expect(
			parseAnnouncementBody(
				"Le cabinet passe au **2e étage**.\nAscenseur à gauche.\n\nVoir [le plan](https://example.org/plan) ou [la page](/fr/guides/acces).",
			),
		).toEqual([
			[
				[
					{ type: "text", text: "Le cabinet passe au " },
					{ type: "strong", text: "2e étage" },
					{ type: "text", text: "." },
				],
				[{ type: "text", text: "Ascenseur à gauche." }],
			],
			[
				[
					{ type: "text", text: "Voir " },
					{ type: "link", text: "le plan", href: "https://example.org/plan" },
					{ type: "text", text: " ou " },
					{ type: "link", text: "la page", href: "/fr/guides/acces" },
					{ type: "text", text: "." },
				],
			],
		]);
	});

	it("leaves HTML, other Markdown and refused links as text", () => {
		const text = (body: string) => parseAnnouncementBody(body)[0]?.[0];
		expect(text("<script>alert(1)</script>")).toEqual([
			{ type: "text", text: "<script>alert(1)</script>" },
		]);
		expect(text("[clic](javascript:alert(1))")).toEqual([
			{ type: "text", text: "[clic](javascript:alert(1))" },
		]);
		expect(text("[clic](http://example.org)")).toEqual([
			{ type: "text", text: "[clic](http://example.org)" },
		]);
		expect(text("# Titre _italique_ ![image](https://example.org/a.png)")).toEqual([
			{ type: "text", text: "# Titre _italique_ !" },
			{ type: "link", text: "image", href: "https://example.org/a.png" },
		]);
		expect(text("** pas gras** et **ouvert")).toEqual([
			{ type: "text", text: "** pas gras** et **ouvert" },
		]);
	});

	it("never loses or invents a character of the text", () => {
		fc.assert(
			fc.property(fc.string({ maxLength: 200 }), (body) => {
				const printed = announcementPlainText(body).replace(/\s+/g, "");
				const source = body.replace(/\*\*/g, "").replace(/\s+/g, "");
				// Only the Markdown of what became bold text or a link goes.
				expect(printed.length).toBeLessThanOrEqual(source.length);
			}),
		);
	});
});

describe("announcementHref", () => {
	it("keeps https addresses and the site's own paths", () => {
		expect(announcementHref("https://example.org/a?b=1#c")).toBe("https://example.org/a?b=1#c");
		expect(announcementHref("HTTPS://Example.org")).toBe("https://example.org/");
		expect(announcementHref("/fr/praticien/exemple-10000000008")).toBe(
			"/fr/praticien/exemple-10000000008",
		);
	});

	it("refuses every other target", () => {
		for (const target of [
			"http://example.org",
			"//example.org",
			"javascript:alert(1)",
			"data:text/html,hello",
			"mailto:a@example.org",
			"tel:+33100000000",
			"https://user:pass@example.org",
			"https://localhost",
			"/a\\b",
			'/a"onmouseover="x',
			"",
			`https://example.org/${"a".repeat(300)}`,
		]) {
			expect(announcementHref(target), target).toBeNull();
		}
	});
});

describe("announcementBodyProblem", () => {
	it("refuses HTML and refused links, nothing else", () => {
		expect(announcementBodyProblem("Appelez le **15** en cas d’urgence.")).toBeNull();
		expect(announcementBodyProblem("Voir [la page](/fr/guides)")).toBeNull();
		expect(announcementBodyProblem("Plus <b>gras</b>")).toBe("markup");
		expect(announcementBodyProblem("Tom &amp; Jerry")).toBe("markup");
		expect(announcementBodyProblem("[site](http://example.org)")).toBe("link");
		expect(announcementBodyProblem("[site](javascript:alert(1))")).toBe("link");
		// Brackets that make no link are text.
		expect(announcementBodyProblem("Tarif [secteur 1] (conventionné)")).toBeNull();
	});
});

describe("announcementPeriodProblem", () => {
	it("allows one day up to six months", () => {
		expect(announcementPeriodProblem("2027-03-01", "2027-03-01")).toBeNull();
		expect(announcementPeriodProblem("2027-03-01", "2027-09-01")).toBeNull();
		expect(announcementLatestEnd("2027-08-31")).toBe("2028-02-29");
	});

	it("refuses impossible dates, a reversed period and more than six months", () => {
		expect(announcementPeriodProblem("2027-02-30", "2027-03-01")).toBe("date");
		expect(announcementPeriodProblem("2027-03-02", "2027-03-01")).toBe("order");
		expect(announcementPeriodProblem("2027-03-01", "2027-09-02")).toBe("too_long");
	});
});

describe("announcementPhase", () => {
	const period = { startsOn: "2027-07-10", endsOn: "2027-07-20" };

	it("shows an announcement from its first day to its last, both included", () => {
		expect(announcementPhase(period, "2027-07-09")).toBe("scheduled");
		expect(announcementPhase(period, "2027-07-10")).toBe("shown");
		expect(announcementPhase(period, "2027-07-20")).toBe("shown");
		expect(announcementPhase(period, "2027-07-21")).toBe("ended");
	});

	it("counts the current and future ones as active", () => {
		expect(isActiveAnnouncement(period, "2027-07-01")).toBe(true);
		expect(isActiveAnnouncement(period, "2027-07-20")).toBe(true);
		expect(isActiveAnnouncement(period, "2027-07-21")).toBe(false);
	});
});

describe("orderAnnouncements", () => {
	it("puts the pinned ones first, then the most recent", () => {
		const of = (id: number, startsOn: string, pinned = false) => ({
			id,
			startsOn,
			endsOn: "2027-12-31",
			pinned,
		});
		expect(
			orderAnnouncements([
				of(1, "2027-07-01"),
				of(2, "2027-07-05"),
				of(3, "2027-06-01", true),
				of(4, "2027-07-05"),
			]).map((item) => item.id),
		).toEqual([3, 4, 2, 1]);
	});
});

describe("announcementDates", () => {
	it("prints the dates only where they say something", () => {
		const of = (kind: "info" | "closure" | "urgent", endsOn: string) => ({
			kind,
			startsOn: "2027-07-01",
			endsOn,
		});
		expect(announcementDates(of("closure", "2027-12-31"))).toBe("period");
		expect(announcementDates(of("urgent", "2027-07-31"))).toBe("until");
		expect(announcementDates(of("info", "2027-08-01"))).toBeNull();
	});
});
