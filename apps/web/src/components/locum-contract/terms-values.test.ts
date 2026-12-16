import { describe, expect, it } from "vitest";
import { contractTermsSchema } from "~/lib/locum-contract-schema";
import { readTerms, type TermsValues, termsValues } from "./terms-values";

const FILLED: TermsValues = {
	...termsValues({ equipment: "un cabinet équipé", paymentDays: 15 }),
	retrocession: "72,5 %",
	dailyMinimum: "350",
};

describe("the terms as typed", () => {
	it("gives what the server accepts, and the same form again", () => {
		const { terms, problems } = readTerms("10", FILLED);
		expect(problems).toEqual({});
		expect(contractTermsSchema.parse(terms)).toEqual(terms);
		expect(terms).toMatchObject({ retrocessionPercent: 72.5, dailyMinimumCents: 35_000 });
		expect(readTerms("10", termsValues(terms ?? {})).terms).toEqual(terms);
	});

	it("names the problem of each field, and only of the clauses that are ticked", () => {
		const blank = termsValues({});
		expect(readTerms("60", blank).problems).toEqual({
			absenceReason: "required",
			retrocession: "required",
			paymentDays: "required",
			equipment: "required",
		});
		expect(
			readTerms("10", {
				...FILLED,
				retrocession: "120",
				dailyMinimum: "0",
				paymentDays: "91",
				equipment: "<b>",
				notice: true,
				noticeDays: "dix",
				restriction: true,
				restrictionMonths: "25",
			}).problems,
		).toEqual({
			retrocession: "tooLarge",
			dailyMinimum: "invalid",
			paymentDays: "tooLarge",
			equipment: "markup",
			noticeDays: "invalid",
			restrictionMonths: "tooLarge",
			restrictionArea: "required",
		});
	});

	it("leaves out a clause the profession does not have", () => {
		const ticked = { ...FILLED, restriction: true, waiver: true, absenceReason: "leave" as const };
		expect(readTerms("70", ticked).terms).toMatchObject({
			nonInstallation: null,
			installationWaiver: true,
		});
	});
});
