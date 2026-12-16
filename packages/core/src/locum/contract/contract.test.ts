import { describe, expect, it } from "vitest";
import {
	CONTRACT_PROFESSIONS,
	CONTRACT_STATUSES,
	type ContractContent,
	type ContractEvent,
	type ContractProfession,
	contractAfter,
	contractDocument,
	councilMessage,
	euros,
	hasContract,
	isConcluded,
	isSameName,
} from ".";

function content(
	profession: ContractProfession,
	terms: Partial<ContractContent["terms"]> = {},
): ContractContent {
	return {
		profession,
		replaced: {
			name: "Camille Specimen",
			rpps: "19999990005",
			address: "1 rue Fictive, 69001 Lyon",
			council: "Conseil départemental du Rhône",
		},
		locum: { name: "Dominique Exemple", rpps: "19999990013", address: "", council: "" },
		place: "1 rue Fictive, 69001 Lyon",
		days: [
			{ date: "2026-12-01", part: "afternoon" },
			{ date: "2026-11-02", part: "full" },
			{ date: "2026-11-03", part: "morning" },
		],
		terms: {
			collectedBy: "locum",
			retrocessionPercent: 72.5,
			dailyMinimumCents: 35_050,
			paymentDays: 15,
			travelAllowances: "locum",
			equipment: "un cabinet équipé et le logiciel du cabinet",
			absenceReason: profession === "60" ? "personal" : null,
			noticeDays: null,
			nonInstallation: null,
			installationWaiver: false,
			...terms,
		},
		amends: null,
	};
}

/** The printed text with plain spaces, as a reader reads it. */
function text(contract: ContractContent): string {
	return contractDocument(contract)
		.blocks.flatMap((block) => {
			if (block.kind === "list") return block.items;
			if (block.kind === "facts") return block.facts.map((fact) => `${fact.label} ${fact.value}`);
			return [block.text];
		})
		.join("\n")
		.replaceAll("\u00a0", " ");
}

describe("the printed contract", () => {
	it("exists for four professions, never for dentists", () => {
		expect(CONTRACT_PROFESSIONS.filter(hasContract)).toEqual(["10", "50", "60", "70"]);
		expect(hasContract("40")).toBe(false);
	});

	it("gives each profession its own version and title", () => {
		const documents = CONTRACT_PROFESSIONS.map((code) => contractDocument(content(code)));
		expect(new Set(documents.map((document) => document.templateVersion)).size).toBe(4);
		expect(new Set(documents.map((document) => document.title)).size).toBe(4);
	});

	it.each(CONTRACT_PROFESSIONS)("states the days, the terms and what is missing (%s)", (code) => {
		const printed = text(content(code));
		expect(printed).toContain("Novembre 2026 : lundi 2, mardi 3 (matin).");
		expect(printed).toContain("Décembre 2026 : mardi 1er (après-midi).");
		expect(printed).toContain("2 jours, entre le 2 novembre 2026 et le 1er décembre 2026");
		expect(printed).toContain("72,5 % de ces honoraires reviennent au Remplaçant");
		expect(printed).toContain("au moins 350,50 € par journée");
		expect(printed).toContain("Adresse professionnelle À compléter");
		expect(printed).toContain("concilier");
		expect(printed).toContain("aucune contre-lettre");
		expect(printed).toContain("L. 4113-9");
		expect(printed).not.toMatch(/undefined|null|NaN/);
	});

	it.each(["10", "50"] as const)(
		"says nothing of an automatic ban on installation (%s)",
		(code) => {
			const printed = text(content(code));
			expect(printed).not.toMatch(/deux ans|trois mois|ne s’installe pas|Clause facultative/);
			const chosen = text(
				content(code, { nonInstallation: { months: 12, area: "la commune de Lyon" } }),
			);
			expect(chosen).toContain("Clause facultative, ajoutée par les parties :");
			expect(chosen).toContain("Pendant 12 mois");
			expect(chosen).toContain("la commune de Lyon");
			expect(chosen).not.toMatch(/deux ans|trois mois/);
		},
	);

	it("recalls the legal rule of nurses and physiotherapists with its own trigger", () => {
		const nurse = text(content("60"));
		expect(nurse).toContain("supérieure à trois mois, consécutifs ou non");
		expect(nurse).toContain("R. 4312-87");
		expect(nurse).not.toContain("au moins trois mois");
		const physio = text(content("70"));
		expect(physio).toContain("pendant au moins trois mois, consécutifs ou non");
		expect(physio).toContain("R. 4321-130");
		expect(physio).not.toContain("supérieure à trois mois");
		for (const code of ["60", "70"] as const) {
			expect(text(content(code))).not.toContain("ne s’appliquera pas");
			expect(text(content(code, { installationWaiver: true }))).toContain("ne s’appliquera pas");
		}
	});

	it("cites the articles of its own profession only", () => {
		const codes = { "10": /R\. 4127/, "50": /R\. 4127/, "60": /R\. 4312/, "70": /R\. 4321/ };
		for (const code of CONTRACT_PROFESSIONS) {
			for (const article of text(content(code)).match(/R\. \d{4}/g) ?? []) {
				expect(article).toMatch(codes[code]);
			}
		}
		// Articles repealed for doctors and midwives, and the one often misquoted.
		expect(text(content("10"))).not.toContain("R. 4127-342");
		expect(text(content("50"))).not.toMatch(/R\. 4127-(86|342|339)/);
	});

	it("gives a reason for the absence only when there is one, never a medical one", () => {
		expect(text(content("60"))).toContain("motif suivant : indisponibilité personnelle.");
		expect(text(content("10"))).not.toContain("motif suivant");
		expect(text(content("60"))).not.toMatch(/maladie|santé du Titulaire/);
	});

	it("links an amendment to the contract it changes", () => {
		const amendment = {
			...content("10"),
			amends: { reference: "REM-1234", signedOn: "2026-10-05" },
		};
		expect(contractDocument(amendment).title).toBe("Avenant au contrat de remplacement (médecin)");
		expect(text(amendment)).toContain("de référence REM-1234, signé le 5 octobre 2026");
	});
});

describe("the contract of a student", () => {
	const student = (
		profession: ContractProfession,
		locum: Partial<ContractContent["locum"]> = {},
	): ContractContent => ({
		...content(profession),
		locum: {
			name: "Noé Exemple",
			rpps: "",
			address: "2 rue Fictive, 69002 Lyon",
			council: "Conseil départemental de l’Ordre (Rhône)",
			licenceUntil: "2027-03-31",
			...locum,
		},
	});

	it.each([
		["10", "étudiant en médecine", "D. 4131-2"],
		["50", "étudiant sage-femme", "D. 4151-16"],
	] as const)("names the licence and the authorisation (%s)", (code, quality, article) => {
		const printed = text(student(code));
		expect(printed).toContain(`Qualité ${quality}, titulaire d’une licence de remplacement`);
		expect(printed).toContain("Licence délivrée par Conseil départemental de l’Ordre (Rhône)");
		expect(printed).toContain("Dernier jour de la licence 31 mars 2027");
		expect(printed).toMatch(/l’autorisation du conseil départemental de l’Ordre/);
		expect(printed).toContain("trois mois au plus et peut être renouvelée");
		expect(printed).toContain(article);
		expect(printed).toContain("Le Titulaire s’engage à faire cet envoi");
		// Registered nowhere, and nothing is missing from their contract.
		expect(printed).not.toMatch(/inscrits?\b/);
		expect(printed).not.toContain("Les parties s’engagent à faire cet envoi");
		expect(printed).not.toContain("À compléter");
		expect(contractDocument(student(code)).templateVersion).not.toBe(
			contractDocument(content(code)).templateVersion,
		);
	});

	it("prints an RPPS number only when there is one, and what is still to complete", () => {
		const number = (printed: string) => printed.match(/^Numéro RPPS .*$/gm);
		expect(number(text(student("10")))).toHaveLength(1);
		expect(number(text(student("10", { rpps: "19999990013" })))).toHaveLength(2);
		expect(text(student("10", { licenceUntil: "" }))).toContain(
			"Dernier jour de la licence À compléter",
		);
	});

	it("exists only where the code lets a student replace", () => {
		expect(() => contractDocument(student("60"))).toThrow();
		expect(() => contractDocument(student("70"))).toThrow();
	});

	it("tells the council of the replaced practitioner who the student is", () => {
		const { body } = councilMessage(student("10"), "practice");
		expect(body.replaceAll("\u00a0", " ")).toContain(
			"Remplaçant : Noé Exemple, étudiant en médecine, licence de remplacement délivrée par : Conseil départemental de l’Ordre (Rhône), valable jusqu’au 31 mars 2027\n",
		);
	});
});

describe("the message to the council", () => {
	it("is signed by its sender and names both parties", () => {
		const message = councilMessage(content("70"), "locum");
		expect(message.subject.replaceAll("\u00a0", " ")).toBe(
			"Contrat de remplacement (masseur-kinésithérapeute), du 2 novembre 2026 au 1er décembre 2026",
		);
		expect(message.body).toContain("Camille Specimen, RPPS 19999990005");
		expect(message.body.trimEnd().endsWith("Dominique Exemple")).toBe(true);
	});
});

describe("the life of a contract", () => {
	const EVENTS: ContractEvent[] = ["propose", "complete", "sign", "reopen", "paper", "void"];

	it("allows these transitions and no other", () => {
		const allowed = CONTRACT_STATUSES.flatMap((status) =>
			EVENTS.flatMap((event) => {
				const to = contractAfter(status, event);
				return to ? [`${status} ${event} ${to}`] : [];
			}),
		);
		expect(allowed).toEqual([
			"draft propose proposed",
			"draft void void",
			"proposed complete proposed",
			"proposed sign partly_signed",
			"proposed reopen draft",
			"proposed paper signed_on_paper",
			"proposed void void",
			"partly_signed complete proposed",
			"partly_signed sign signed",
			"partly_signed reopen draft",
			"partly_signed paper signed_on_paper",
			"partly_signed void void",
			"signed_on_paper reopen draft",
		]);
		expect(CONTRACT_STATUSES.filter(isConcluded)).toEqual(["signed", "signed_on_paper"]);
	});
});

describe("formats", () => {
	it("compares names without accents, case or order", () => {
		expect(isSameName("élodie MARTIN-durand", "Elodie Martin Durand")).toBe(true);
		expect(isSameName("Durand Martin Elodie", "Elodie Martin-Durand")).toBe(true);
		expect(isSameName("Elodie Martin", "Elodie Martin-Durand")).toBe(false);
		expect(isSameName("", "")).toBe(false);
	});

	it("writes amounts as French does", () => {
		expect(euros(123_456_705)).toBe("1\u00a0234\u00a0567,05\u00a0€");
	});
});
