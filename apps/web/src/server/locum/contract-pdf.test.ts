import {
	CONTRACT_PROFESSIONS,
	type ContractContent,
	type ContractProfession,
} from "@apercura/core/locum/contract";
import { describe, expect, it } from "vitest";
import { termsFor } from "~/lib/locum-contract-schema";
import { pdfText } from "~/test/pdf-text";
import { contractPdf, sha256 } from "./contract-pdf";

const DATE = new Date("2026-10-05T09:30:00Z");
const IDENTITY = { reference: "REM-0A1B2C3D", version: 2 };

/** Every clause the profession offers, filled in. */
function content(profession: ContractProfession): ContractContent {
	const terms = termsFor(profession, {
		collectedBy: profession === "10" ? "locum" : "practice",
		retrocessionPercent: 72.5,
		dailyMinimumCents: 35_000,
		paymentDays: 15,
		travelAllowances: "locum",
		equipment: "un cabinet équipé, le logiciel du cabinet et le secrétariat",
		absenceReason: "leave",
		noticeDays: 10,
		nonInstallation: { months: 12, area: "la commune de Lyon" },
		installationWaiver: true,
	});
	if (!terms) throw new Error("No terms");
	return {
		profession,
		replaced: {
			name: "Camille Specimen",
			rpps: "19999990005",
			address: "1 rue Fictive, 69001 Lyon",
			council: "Conseil départemental du Rhône",
		},
		locum: {
			name: "Dominique Exemple",
			rpps: "19999990013",
			address: "2 rue Fictive, 69002 Lyon",
			council: "Conseil départemental de l’Ain",
		},
		place: "Cabinet Fictif, 1 rue Fictive, 69001 Lyon",
		days: [
			{ date: "2026-11-02", part: "full" },
			{ date: "2026-11-03", part: "morning" },
			{ date: "2026-12-01", part: "full" },
		],
		terms,
		amends: null,
	};
}

const render = (profession: ContractProfession) =>
	contractPdf(content(profession), { date: DATE, identity: IDENTITY });

describe("the contract's PDF", () => {
	/*
	 * A contract already signed keeps the text it had; these are the texts of the versions in
	 * force. If one changes, give its template a new version before updating the file.
	 */
	it.each(CONTRACT_PROFESSIONS)("prints the whole contract (%s)", async (profession) => {
		const { bytes, templateVersion } = await render(profession);
		const text = pdfText(bytes).replaceAll(" ", " ");
		expect(text).toContain(`modèle ${templateVersion}`);
		expect(text).not.toContain("?");
		await expect(text).toMatchFileSnapshot(`./__snapshots__/contract-${templateVersion}.txt`);
	});

	it.each(["10", "50"] as const)("prints the whole contract of a student (%s)", async (code) => {
		const registered = content(code);
		const { bytes, templateVersion } = await contractPdf(
			{
				...registered,
				locum: {
					...registered.locum,
					rpps: "",
					council: "Conseil départemental de l’Ordre (Ain)",
					licenceUntil: "2027-03-31",
				},
			},
			{ date: DATE, identity: IDENTITY },
		);
		const text = pdfText(bytes).replaceAll(" ", " ");
		expect(text).toContain(`modèle ${templateVersion}`);
		await expect(text).toMatchFileSnapshot(`./__snapshots__/contract-${templateVersion}.txt`);
	});

	it("gives the same bytes for the same contract, and others for another", async () => {
		const one = sha256((await render("10")).bytes);
		expect(sha256((await render("10")).bytes)).toBe(one);
		const other = { ...content("10"), place: "Ailleurs" };
		const { bytes } = await contractPdf(other, { date: DATE, identity: IDENTITY });
		expect(sha256(bytes)).not.toBe(one);
	});

	it("is a tagged French document with a title", async () => {
		const source = (await render("70")).bytes.toString("latin1");
		expect(source).toContain("/Lang (fr-FR)");
		expect(source).toContain("/StructTreeRoot");
		expect(source).toContain("/DisplayDocTitle true");
	});

	it("lists the signatures and the hash of what was signed, and says what they are worth", async () => {
		const { bytes } = await contractPdf(content("60"), {
			date: DATE,
			identity: IDENTITY,
			signed: {
				documentSha256: "ab".repeat(32),
				signatures: [
					{
						side: "practice",
						name: "Camille SPECIMEN",
						at: new Date("2026-10-06T08:00:00Z"),
						mfaVerifiedAt: new Date("2026-10-06T07:58:00Z"),
					},
					{
						side: "locum",
						name: "Dominique Exemple",
						at: new Date("2026-10-07T18:30:05Z"),
						mfaVerifiedAt: new Date("2026-10-07T18:29:00Z"),
					},
				],
			},
		});
		const text = pdfText(bytes).replaceAll(" ", " ");
		const page = text.slice(text.indexOf("Page de signature")).replace(/\s+/g, " ");
		expect(page).toContain("signature électronique simple");
		expect(page).toContain("Ce n’est pas une signature électronique qualifiée");
		expect(page.replaceAll(" ", "")).toContain("ab".repeat(32));
		expect(page).toContain("Camille SPECIMEN");
		expect(page).toContain("6 octobre 2026 à 08:00:00 (UTC)");
		expect(page).toContain("7 octobre 2026 à 18:30:05 (UTC)");
		expect(page).toContain("infirmier-2026-12");
		// Signed on screen: no lines left to sign by hand.
		expect(text).not.toContain("Pour signer sur papier");
	});
});
