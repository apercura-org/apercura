import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	addDays,
	applicationRefusal,
	contactsVisible,
	DAY_PARTS,
	daysOfPeriod,
	daysProblem,
	daysSpan,
	engagementStatusOn,
	fittingDays,
	freePart,
	halfDaySlot,
	isUrgent,
	LOCUM_PROFESSIONS,
	LOCUM_RULES,
	type LocumDay,
	MAX_MISSION_DAYS,
	MISSION_STATUSES,
	type MissionEvent,
	missionAfter,
	missionStatusOn,
	namesSoftware,
	overlappingDates,
	periodLength,
	proposalExpiresAt,
	proposalStatusAt,
	REGISTERED_ONLY_RULES,
	STUDENT_RULES,
	startOfDay,
	studentsMayReplace,
} from ".";

const PARIS = "Europe/Paris";

const dateArb = fc.integer({ min: 0, max: 3000 }).map((offset) => addDays("2026-01-01", offset));
const dayArb: fc.Arbitrary<LocumDay> = fc.record({
	date: dateArb,
	part: fc.constantFrom(...DAY_PARTS),
});
const daysArb = fc.uniqueArray(dayArb, {
	minLength: 1,
	maxLength: 40,
	selector: (day) => day.date,
});

describe("days of a replacement", () => {
	it("expands a period into its chosen weekdays", () => {
		// 2027-01-04 is a Monday.
		expect(
			daysOfPeriod({ from: "2027-01-04", to: "2027-01-15", weekdays: [1, 5], part: "morning" }),
		).toEqual([
			{ date: "2027-01-04", part: "morning" },
			{ date: "2027-01-08", part: "morning" },
			{ date: "2027-01-11", part: "morning" },
			{ date: "2027-01-15", part: "morning" },
		]);
	});

	it("gives nothing for a reversed period or without a weekday", () => {
		const all = [1, 2, 3, 4, 5, 6, 7] as const;
		expect(
			daysOfPeriod({ from: "2027-01-15", to: "2027-01-04", weekdays: all, part: "full" }),
		).toEqual([]);
		expect(
			daysOfPeriod({ from: "2027-01-04", to: "9999-12-31", weekdays: [], part: "full" }),
		).toEqual([]);
	});

	it("stops one day over the limit", () => {
		const days = daysOfPeriod({
			from: "2027-01-04",
			to: "9999-12-31",
			weekdays: [3],
			part: "full",
		});
		expect(days).toHaveLength(MAX_MISSION_DAYS + 1);
		expect(daysProblem(days, "2027-01-01")).toBe("too_many");
	});

	it("crosses a clock change and a leap day without losing a day", () => {
		expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
		expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
		expect(periodLength("2027-03-27", "2027-03-29")).toBe(3);
	});

	it("names what is wrong with the days", () => {
		const today = "2027-01-10";
		const day = (date: string): LocumDay => ({ date, part: "full" });
		expect(daysProblem([], today)).toBe("empty");
		expect(daysProblem([day("2027-02-30")], today)).toBe("invalid");
		expect(daysProblem([day("2027-01-11"), day("2027-01-11")], today)).toBe("duplicate");
		expect(daysProblem([day("2027-01-11"), day("2027-01-09")], today)).toBe("past");
		expect(daysProblem([day("2027-01-10")], today)).toBeNull();
	});

	it("derives the first and last day whatever the order", () => {
		fc.assert(
			fc.property(daysArb, (days) => {
				const { startsOn, endsOn } = daysSpan(days);
				const dates = days.map((day) => day.date).sort();
				expect([startsOn, endsOn]).toEqual([dates[0], dates.at(-1)]);
			}),
		);
		expect(() => daysSpan([])).toThrow(RangeError);
	});
});

describe("half-days", () => {
	it("numbers two half-days per civil day", () => {
		expect(halfDaySlot({ date: "1970-01-01", part: "full" })).toEqual([0, 2]);
		expect(halfDaySlot({ date: "1970-01-02", part: "morning" })).toEqual([2, 3]);
		expect(halfDaySlot({ date: "1970-01-02", part: "afternoon" })).toEqual([3, 4]);
	});

	it("lets a morning and an afternoon of one day stand together", () => {
		const on = (part: LocumDay["part"]): LocumDay[] => [{ date: "2027-01-12", part }];
		expect(overlappingDates(on("morning"), on("afternoon"))).toEqual([]);
		expect(overlappingDates(on("morning"), on("full"))).toEqual(["2027-01-12"]);
		expect(overlappingDates(on("morning"), on("morning"))).toEqual(["2027-01-12"]);
	});

	it("finds an overlap exactly when two days share a half", () => {
		const halves = (day: LocumDay) =>
			day.part === "full" ? ["morning", "afternoon"] : [day.part as string];
		fc.assert(
			fc.property(daysArb, daysArb, (one, other) => {
				const expected = one
					.filter((a) =>
						other.some(
							(b) => a.date === b.date && halves(a).some((half) => halves(b).includes(half)),
						),
					)
					.map((day) => day.date)
					.sort();
				expect(overlappingDates(one, other)).toEqual(expected);
				expect(overlappingDates(other, one)).toEqual(expected);
			}),
		);
	});
});

describe("status", () => {
	it("allows only the documented mission transitions", () => {
		const allowed: Record<MissionEvent, Record<string, string>> = {
			edit: { draft: "draft", open: "open" },
			publish: { draft: "open" },
			fill: { open: "filled" },
			reopen: { filled: "open" },
			cancel: { draft: "cancelled", open: "cancelled", filled: "cancelled" },
		};
		for (const [event, transitions] of Object.entries(allowed)) {
			for (const status of MISSION_STATUSES) {
				expect(missionAfter(status, event as MissionEvent), `${status} ${event}`).toBe(
					transitions[status] ?? null,
				);
			}
		}
	});

	it("expires an open mission the day after its first day", () => {
		const mission = { status: "open", startsOn: "2027-01-12" } as const;
		expect(missionStatusOn(mission, "2027-01-12")).toBe("open");
		expect(missionStatusOn(mission, "2027-01-13")).toBe("expired");
		expect(missionStatusOn({ ...mission, status: "draft" }, "2027-01-13")).toBe("draft");
	});

	it("completes an engagement after its last day, and shows the contacts 30 days more", () => {
		const engagement = { status: "confirmed", endsOn: "2027-01-31" } as const;
		expect(engagementStatusOn(engagement, "2027-01-31")).toBe("confirmed");
		expect(engagementStatusOn(engagement, "2027-02-01")).toBe("completed");
		expect(contactsVisible(engagement, "2027-03-02")).toBe(true);
		expect(contactsVisible(engagement, "2027-03-03")).toBe(false);
		expect(contactsVisible({ ...engagement, status: "cancelled" }, "2027-01-15")).toBe(false);
	});
});

describe("urgency", () => {
	it("starts at midnight, or noon for an afternoon, at the practice", () => {
		const morning = startOfDay({ date: "2027-01-12", part: "morning" }, PARIS);
		expect(new Date(morning).toISOString()).toBe("2027-01-11T23:00:00.000Z");
		const afternoon = startOfDay({ date: "2027-01-12", part: "afternoon" }, "Indian/Reunion");
		expect(new Date(afternoon).toISOString()).toBe("2027-01-12T08:00:00.000Z");
	});

	it("counts real hours across both clock changes", () => {
		// Clocks go forward on 2027-03-28: midnight to midnight, two days last 47 hours.
		const spring: LocumDay = { date: "2027-03-29", part: "full" };
		expect(isUrgent(spring, PARIS, Date.parse("2027-03-26T22:00:00Z"))).toBe(true);
		expect(isUrgent(spring, PARIS, Date.parse("2027-03-26T21:59:59Z"))).toBe(false);
		// Clocks go back on 2027-10-31: the same two days last 49 hours.
		const autumn: LocumDay = { date: "2027-11-01", part: "full" };
		expect(isUrgent(autumn, PARIS, Date.parse("2027-10-29T22:30:00Z"))).toBe(false);
		expect(isUrgent(autumn, PARIS, Date.parse("2027-10-29T23:00:00Z"))).toBe(true);
	});

	it("never stops being urgent as the start comes closer", () => {
		fc.assert(
			fc.property(dayArb, fc.nat(200), fc.nat(200), (day, hoursBefore, later) => {
				const at = startOfDay(day, PARIS) - hoursBefore * 3_600_000;
				if (isUrgent(day, PARIS, at)) {
					expect(isUrgent(day, PARIS, at + later * 3_600_000)).toBe(true);
				}
			}),
		);
	});
});

describe("who may apply", () => {
	const mission = {
		professionCode: "10",
		listingSlug: "cardiologue",
		organizationId: "practice",
		acceptsStudents: true,
		endsOn: "2027-01-29",
	};
	const person = {
		professionCode: "10",
		listingSlug: "cardiologue",
		organizationIds: ["mine"],
		licence: null,
	};

	it("asks a doctor for the same specialty, the others for the same profession", () => {
		expect(applicationRefusal(person, mission)).toBeNull();
		expect(applicationRefusal({ ...person, listingSlug: "medecin-generaliste" }, mission)).toBe(
			"specialty",
		);
		expect(applicationRefusal({ ...person, professionCode: "50" }, mission)).toBe("profession");
		const dentist = { professionCode: "40", listingSlug: "chirurgien-dentiste" };
		expect(
			applicationRefusal(
				{ ...person, ...dentist, listingSlug: "orthodontiste" },
				{ ...mission, ...dentist },
			),
		).toBeNull();
	});

	it("refuses one's own practice first", () => {
		expect(
			applicationRefusal(
				{ ...person, professionCode: "50", organizationIds: ["mine", "practice"] },
				mission,
			),
		).toBe("own_practice");
	});

	it("asks a student for a practice that takes them, and a licence that covers every day", () => {
		const student = { ...person, licence: { expiresOn: "2027-01-29" } };
		expect(applicationRefusal(student, mission)).toBeNull();
		expect(applicationRefusal(student, { ...mission, endsOn: "2027-01-30" })).toBe("licence");
		const registeredOnly = { ...mission, acceptsStudents: false };
		expect(applicationRefusal(student, registeredOnly)).toBe("students");
		expect(applicationRefusal(person, registeredOnly)).toBeNull();
	});
});

describe("software", () => {
	it("finds a known name in what the practice typed, whatever the case, accents or version", () => {
		expect(namesSoftware("Logiciel Exemple", "logiciel exemple")).toBe(true);
		expect(namesSoftware("TÉLÉ-Fictif v3, Agenda Exemple", "Télé Fictif")).toBe(true);
		expect(namesSoftware("TÉLÉ-Fictif v3, Agenda Exemple", "Agenda Exemple")).toBe(true);
	});

	it("matches whole words only, and nothing when either side is silent", () => {
		expect(namesSoftware("Medifictif", "Medi")).toBe(false);
		expect(namesSoftware("Agenda Exemple", "Logiciel Exemple")).toBe(false);
		expect(namesSoftware(null, "Logiciel Exemple")).toBe(false);
		expect(namesSoftware("Logiciel Exemple", "-")).toBe(false);
	});
});

describe("rules", () => {
	it("cites a source for every rule of every profession", () => {
		const keys: string[] = [];
		for (const profession of LOCUM_PROFESSIONS) {
			const students = studentsMayReplace(profession)
				? STUDENT_RULES[profession]
				: [REGISTERED_ONLY_RULES[profession]];
			expect(LOCUM_RULES[profession].length, profession).toBeGreaterThan(0);
			expect(students.length, profession).toBeGreaterThan(0);
			const rules = [...LOCUM_RULES[profession], ...students];
			for (const rule of rules) {
				keys.push(rule.key);
				expect(rule.articles.length > 0 || rule.source !== undefined, rule.key).toBe(true);
				for (const article of rule.articles) expect(article).toMatch(/^[DLR]\.\d{4}-\d{1,3}$/);
			}
		}
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe("the days a locum can work", () => {
	it("keeps of a day what no replacement has taken", () => {
		expect(freePart("full", [])).toBe("full");
		expect(freePart("full", ["morning"])).toBe("afternoon");
		expect(freePart("full", ["morning", "afternoon"])).toBeNull();
		expect(freePart("afternoon", ["morning"])).toBe("afternoon");
		expect(freePart("morning", ["full"])).toBeNull();
	});

	it("never offers a half-day that is taken", () => {
		const part = fc.constantFrom(...DAY_PARTS);
		fc.assert(
			fc.property(part, fc.array(part, { maxLength: 2 }), (wanted, taken) => {
				const left = freePart(wanted, taken);
				if (left === null) return;
				const date = "2027-01-04";
				for (const gone of taken) {
					expect(overlappingDates([{ date, part: left }], [{ date, part: gone }])).toEqual([]);
				}
			}),
		);
	});

	it("counts a day only when the whole part asked for is available", () => {
		const mission: LocumDay[] = [
			{ date: "2027-01-04", part: "full" },
			{ date: "2027-01-05", part: "morning" },
			{ date: "2027-01-06", part: "afternoon" },
			{ date: "2027-01-07", part: "full" },
		];
		const available: LocumDay[] = [
			{ date: "2027-01-04", part: "morning" },
			{ date: "2027-01-05", part: "full" },
			{ date: "2027-01-06", part: "afternoon" },
		];
		expect(fittingDays(mission, available)).toEqual(["2027-01-05", "2027-01-06"]);
		expect(fittingDays(mission, [])).toEqual([]);
	});
});

describe("a direct proposal", () => {
	const at = (iso: string) => Date.parse(iso);
	const now = at("2027-01-04T08:00:00Z");

	it("ends after the delay chosen, and at the latest when the first day starts", () => {
		expect(proposalExpiresAt({ date: "2027-02-01", part: "full" }, PARIS, 48, now)).toBe(
			at("2027-01-06T08:00:00Z"),
		);
		expect(proposalExpiresAt({ date: "2027-01-05", part: "full" }, PARIS, 48, now)).toBe(
			at("2027-01-04T23:00:00Z"),
		);
		expect(proposalExpiresAt({ date: "2027-01-05", part: "afternoon" }, PARIS, 48, now)).toBe(
			at("2027-01-05T11:00:00Z"),
		);
	});

	it("can still be accepted the same day when the first day has begun", () => {
		expect(proposalExpiresAt({ date: "2027-01-04", part: "full" }, PARIS, 48, now)).toBe(
			at("2027-01-04T23:00:00Z"),
		);
	});

	it("is closed once its time is over, an answered one keeping its answer", () => {
		expect(proposalStatusAt({ status: "pending", expiresAt: now + 1 }, now)).toBe("pending");
		expect(proposalStatusAt({ status: "pending", expiresAt: now }, now)).toBe("closed");
		expect(proposalStatusAt({ status: "accepted", expiresAt: now }, now)).toBe("accepted");
	});
});
