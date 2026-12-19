import { describe, expect, it } from "vitest";
import { announcementSchema } from "./announcement-schema";

const valid = {
	id: null,
	kind: "info",
	title: "  Le cabinet   déménage ",
	body: "À partir du 3 mars, **2e étage**.\r\n\r\n\r\nVoir [le plan](https://example.org/plan).",
	startsOn: "2027-03-01",
	endsOn: "2027-03-31",
	pinned: false,
};

const issuesOf = (values: Record<string, unknown>) =>
	announcementSchema.safeParse({ ...valid, ...values }).error?.issues.map((issue) => ({
		path: issue.path.join("."),
		message: issue.message,
	})) ?? [];

describe("announcementSchema", () => {
	it("trims the title and the lines of the body", () => {
		expect(announcementSchema.parse(valid)).toMatchObject({
			title: "Le cabinet déménage",
			body: "À partir du 3 mars, **2e étage**.\n\nVoir [le plan](https://example.org/plan).",
		});
	});

	it("refuses an empty or too long title, and markup in it", () => {
		expect(issuesOf({ title: "   " })).toEqual([{ path: "title", message: "required" }]);
		expect(issuesOf({ title: "a".repeat(81) })).toEqual([{ path: "title", message: "tooLong" }]);
		expect(issuesOf({ title: "[lien](https://example.org)" })).toEqual([
			{ path: "title", message: "markup" },
		]);
	});

	it("refuses a body too long, with HTML, or with a link anywhere else than https or this site", () => {
		expect(issuesOf({ body: "a".repeat(601) })).toEqual([{ path: "body", message: "tooLong" }]);
		expect(issuesOf({ body: "<img src=x onerror=alert(1)>" })).toEqual([
			{ path: "body", message: "markup" },
		]);
		expect(issuesOf({ body: "[clic](javascript:alert(1))" })).toEqual([
			{ path: "body", message: "link" },
		]);
	});

	it("allows six months at most, and never a kind it does not know", () => {
		expect(issuesOf({ endsOn: "2027-09-01" })).toEqual([]);
		expect(issuesOf({ endsOn: "2027-09-02" })).toEqual([{ path: "endsOn", message: "too_long" }]);
		expect(issuesOf({ endsOn: "2027-02-28" })).toEqual([{ path: "endsOn", message: "order" }]);
		expect(issuesOf({ kind: "advert" })).toHaveLength(1);
	});
});
