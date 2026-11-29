import { describe, expect, it } from "vitest";
import type { SitePayload } from "~/server/queries/types";
import { actionPlan, formatPhone, placeStep, type SiteView } from "./practitioner-view";

let nextId = 1;

/** A place as the practitioner page shows it, with only what the next step reads. */
function place(
	practiceKind: string,
	options: { name?: string; phone?: string; establishment?: string } = {},
): SiteView {
	const id = nextId++;
	return {
		activityId: id,
		practiceKind,
		modeCode: null,
		roleCode: null,
		isPrimary: id === 1,
		site: { id } as SitePayload,
		name: options.name ?? `Place ${id}`,
		addressLines: [],
		coordinates: null,
		phone: options.phone
			? { e164: options.phone, display: options.phone, switchboard: false }
			: null,
		establishment: options.establishment
			? { name: options.establishment, slug: options.establishment.toLowerCase() }
			: null,
	};
}

describe("formatPhone", () => {
	it("prints a French number stored with the trunk 0 after its code (#209)", () => {
		expect(formatPhone("+330472000000")).toBe("04 72 00 00 00");
		expect(formatPhone("+33472000000")).toBe("04 72 00 00 00");
	});

	it("leaves the other plans' numbers to their own format", () => {
		expect(formatPhone("+390612345678")).not.toContain("+33");
	});
});

describe("placeStep", () => {
	it("reads one place the way a search or listing result does", () => {
		const step = (practiceKind: string | null, hasPhone: boolean, hasEstablishment: boolean) =>
			placeStep({ practiceKind, hasPhone, hasEstablishment });
		expect(step("locum", true, true)).toBe("locum");
		expect(step("hospital", true, true)).toBe("establishment");
		expect(step("hospital", true, false)).toBe("call");
		expect(step("office", true, true)).toBe("call");
		expect(step("health_center", false, false)).toBe("no_phone");
		expect(step(null, true, false)).toBe("page");
	});
});

describe("actionPlan", () => {
	it("has no step without a place", () => {
		expect(actionPlan([])).toBeNull();
	});

	it("calls the first place when it publishes a number, without naming it", () => {
		const first = place("office", { phone: "+33100000001" });
		const plan = actionPlan([first, place("office", { phone: "+33100000002" })]);
		expect(plan).toMatchObject({ kind: "call", site: first, fallback: false });
		expect(plan?.kind === "call" && plan.phone.e164).toBe("+33100000001");
	});

	it("calls a later place when the first publishes no number, and says it is another place", () => {
		const second = place("health_center", { name: "CDS Ledru Rollin", phone: "+33600000000" });
		const plan = actionPlan([place("office"), second]);
		expect(plan).toMatchObject({ kind: "call", site: second, fallback: true });
		expect(plan?.kind === "call" && plan.phone.e164).toBe("+33600000000");
	});

	it("goes through the establishment of a later hospital place", () => {
		const hospital = place("hospital", { phone: "+33100000003", establishment: "CHU" });
		const plan = actionPlan([place("office"), place("health_center"), hospital]);
		expect(plan).toMatchObject({ kind: "establishment", site: hospital, fallback: true });
		expect(plan?.kind === "establishment" && plan.establishment.slug).toBe("chu");
	});

	it("keeps the first place's establishment ahead of a later number", () => {
		const hospital = place("hospital", { establishment: "CHU" });
		const plan = actionPlan([hospital, place("office", { phone: "+33100000004" })]);
		expect(plan).toMatchObject({ kind: "establishment", site: hospital, fallback: false });
	});

	it("says no number is published for the first place when no place can act", () => {
		const first = place("office");
		expect(actionPlan([first, place("hospital")])).toEqual({ kind: "no_phone", site: first });
	});

	it("calls a later place rather than stopping at a locum first place", () => {
		const second = place("office", { phone: "+33100000005" });
		expect(actionPlan([place("locum"), second])).toMatchObject({
			kind: "call",
			site: second,
			fallback: true,
		});
	});

	it("is a locum when no place can act and one is a locum activity", () => {
		const locum = place("locum", { phone: "+33100000006" });
		expect(actionPlan([locum])).toEqual({ kind: "locum", site: locum });
		const later = place("locum");
		expect(actionPlan([place("office"), later])).toEqual({ kind: "locum", site: later });
	});
});
