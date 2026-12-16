import { daysSpan } from "../days";
import { dayCount, daysByMonth, euros, frenchDate, percent } from "./format";
import type {
	AbsenceReason,
	ContractBlock,
	ContractContent,
	ContractPerson,
	ContractProfession,
} from "./types";
import { isStudent } from "./types";

/*
 * The wording of the replacement contracts.
 *
 * - Always French, whatever language the interface is read in: a contract between two practitioners
 *   in France, read by their councils of the Ordre. So it lives here and not in the interface
 *   catalogs, where a translation could change what two people sign.
 * - Original text. The models published by the Ordres may not be reproduced without their written
 *   permission: cover the same subjects, never copy or paraphrase one.
 * - Every article cited is of the Code de la santé publique unless noted, and was checked against
 *   the text in force in December 2026. State no rule here that was not.
 * - A template version is recorded with each signature. Any change that alters a printed contract,
 *   here or in `format.ts`, must change the version of every profession it touches: the golden
 *   texts of `apps/web/src/server/locum/contract-pdf.test.ts` fail until they are reviewed.
 */

interface Clause {
	title: string;
	blocks: ContractBlock[];
}

/** What differs between the professions. */
interface Template {
	version: string;
	/** Used in the title and in the subject: "de médecin". */
	professionName: string;
	/** Only a registered colleague may replace: the rule as this profession's code has it. */
	purpose: string;
	/** The replaced practitioner stops practising meanwhile. */
	pause: string;
	/** Added to the clause on independence. */
	independence: string[];
	/** Added to the clause on fees. */
	fees: string[];
	/** End of the replacement and continuity of care. */
	end: string;
	/** Article of the sworn statement, where the code has one. */
	statementArticle: string | null;
	installation: (content: ContractContent) => ContractBlock[];
	/** Who tells and who sends to the council. */
	council: string[];
	/** Set where the code lets a student replace: what it then says instead. */
	student?: StudentTemplate;
}

/** A student is registered with no council: their contract names their licence. */
interface StudentTemplate {
	version: string;
	/** Printed after their name. */
	quality: string;
	purpose: string;
	/** The council's authorisation, which the licence does not stand for. */
	authorisation: string;
}

const paragraph = (text: string): ContractBlock => ({ kind: "paragraph", text });
/** Printed before every clause the parties chose to add. */
const optional = (): ContractBlock => ({
	kind: "paragraph",
	text: "Clause facultative, ajoutée par les parties :",
	tone: "strong",
});

const ABSENCE: Record<AbsenceReason, string> = {
	leave: "congés",
	training: "formation",
	duties: "mandat syndical ou ordinal",
	personal: "indisponibilité personnelle",
};

const BEFORE_FIRST_DAY =
	"Les parties s’engagent à faire cet envoi avant le premier jour du remplacement.";
/** A student has no council of their own to send it to. */
const BEFORE_FIRST_DAY_STUDENT =
	"Le Titulaire s’engage à faire cet envoi avant le premier jour du remplacement.";

/** Doctors and midwives: an installation is restricted only by a clause the parties wrote. */
function chosenRestriction(
	content: ContractContent,
	texts: { none: string; release: string },
): ContractBlock[] {
	const clause = content.terms.nonInstallation;
	if (!clause) return [paragraph(texts.none)];
	return [
		optional(),
		paragraph(
			`Pendant ${clause.months} mois après le dernier jour du remplacement, le Remplaçant ne s’installe pas dans un cabinet où il pourrait entrer en concurrence directe avec le Titulaire, dans la zone suivante : ${clause.area}`,
		),
		paragraph(texts.release),
	];
}

/** Nurses and physiotherapists: the rule of their code, then the agreement that sets it aside. */
function legalRestriction(content: ContractContent, rule: string): ContractBlock[] {
	if (!content.terms.installationWaiver) return [paragraph(rule)];
	return [
		paragraph(rule),
		optional(),
		paragraph(
			"Les parties conviennent que cette interdiction ne s’appliquera pas au Remplaçant à l’issue du présent remplacement. Elles notifient cet accord au conseil départemental de l’Ordre en lui communiquant le contrat.",
		),
	];
}

const TEMPLATES: Record<ContractProfession, Template> = {
	"10": {
		version: "medecin-2026-12",
		professionName: "médecin",
		purpose:
			"Le remplacement est temporaire et le Remplaçant est inscrit au tableau de l’Ordre des médecins (article R. 4127-65).",
		pause:
			"Pendant la durée du remplacement, le Titulaire cesse toute activité médicale, sauf dérogation accordée par le conseil départemental de l’Ordre (article R. 4127-65).",
		independence: [],
		fees: [],
		end: "Le remplacement terminé, le Remplaçant cesse toute activité s’y rapportant et transmet au Titulaire les informations nécessaires à la continuité des soins (article R. 4127-66).",
		statementArticle: "R. 4127-91",
		installation: (content) =>
			chosenRestriction(content, {
				none: "Le contrat ne contient aucune clause de non-réinstallation : le Remplaçant reste libre de s’installer où il le souhaite (article R. 4127-86).",
				release:
					"Le Remplaçant peut s’y installer malgré cette clause avec l’accord du Titulaire ou, à défaut, avec l’autorisation du conseil départemental de l’Ordre (article R. 4127-86).",
			}),
		council: [
			"Sauf urgence, le Titulaire indique au préalable à son conseil départemental de l’Ordre le nom et la qualité du Remplaçant, ainsi que les dates et la durée du remplacement (article R. 4127-65).",
			"Le contrat et ses avenants sont communiqués au conseil départemental de l’Ordre dans le mois qui suit leur signature (articles L. 4113-9 et R. 4127-91).",
		],
		student: {
			version: "medecin-etudiant-2026-12",
			quality: "étudiant en médecine",
			purpose:
				"Le remplacement est temporaire. Le Remplaçant est étudiant en médecine et remplace dans les conditions prévues pour les étudiants (articles R. 4127-65 et L. 4131-2).",
			authorisation:
				"La licence de remplacement ne suffit pas : le remplacement suppose aussi l’autorisation du conseil départemental de l’Ordre dont relève le Titulaire, que celui-ci demande. Elle vaut pour trois mois au plus et peut être renouvelée (articles L. 4131-2 et D. 4131-2).",
		},
	},
	"50": {
		version: "sage-femme-2026-12",
		professionName: "sage-femme",
		purpose:
			"Le remplacement est temporaire et le Remplaçant est inscrit au tableau de l’Ordre des sages-femmes (article R. 4127-357).",
		pause:
			"Pendant la durée du remplacement, le Titulaire cesse toute activité, sauf dérogation accordée par le conseil départemental de l’Ordre (articles R. 4127-357 et R. 4127-358).",
		independence: [],
		fees: [],
		end: "Le remplacement terminé, le Remplaçant cesse toute activité s’y rapportant et transmet au Titulaire les informations nécessaires à la continuité des soins (article R. 4127-357).",
		statementArticle: null,
		installation: (content) =>
			chosenRestriction(content, {
				none: "Le contrat ne limite pas l’installation du Remplaçant après le remplacement.",
				release:
					"Les parties jugent cette limite proportionnée dans le temps et dans l’espace. Le Titulaire peut y renoncer par écrit à tout moment.",
			}),
		council: [
			"Sauf urgence, le Titulaire indique au préalable à son conseil départemental de l’Ordre le nom et la qualité du Remplaçant, ainsi que les dates et la durée du remplacement (article R. 4127-357).",
			"Le contrat et ses avenants sont communiqués au conseil départemental de l’Ordre dans le mois qui suit leur signature (articles L. 4113-9 et R. 4127-361).",
		],
		student: {
			version: "sage-femme-etudiant-2026-12",
			quality: "étudiant sage-femme",
			purpose:
				"Le remplacement est temporaire. Le Remplaçant est étudiant sage-femme et remplace dans les conditions prévues pour les étudiants (articles R. 4127-357 et L. 4151-6).",
			authorisation:
				"Le remplacement suppose l’autorisation du conseil départemental de l’Ordre du lieu du remplacement, que le Titulaire demande. Elle vaut pour trois mois au plus et peut être renouvelée (articles L. 4151-6 et D. 4151-16).",
		},
	},
	"60": {
		version: "infirmier-2026-12",
		professionName: "infirmier",
		purpose:
			"Le remplacement est temporaire et le Remplaçant est inscrit à l’Ordre des infirmiers (article R. 4312-83).",
		pause:
			"Pendant la durée du remplacement, le Titulaire s’abstient de toute activité professionnelle infirmière, sauf pour porter assistance à une personne en péril ou répondre à une demande de l’autorité en cas d’urgence, de sinistre ou de calamité (article R. 4312-84).",
		independence: [
			"S’il n’est pas installé, le Remplaçant déclare être titulaire d’une autorisation de remplacement en cours de validité, délivrée par le conseil départemental de l’Ordre auquel il est inscrit, et en remet une copie au Titulaire. Il déclare ne pas remplacer plus de deux infirmiers en même temps (article R. 4312-83).",
			"Le Remplaçant facture ses actes avec sa propre carte de professionnel de santé (article 11 de la convention nationale des infirmiers).",
		],
		fees: [
			"Le reversement prévu par ce contrat n’est pas considéré comme un partage d’honoraires (article R. 4312-30).",
		],
		end: "Sa mission terminée et la continuité des soins assurée, le Remplaçant abandonne l’ensemble de ses activités de remplacement auprès des patients du Titulaire (article R. 4312-87).",
		statementArticle: null,
		installation: (content) =>
			legalRestriction(
				content,
				"Règle applicable : un infirmier qui a remplacé un confrère pendant une durée totale supérieure à trois mois, consécutifs ou non, ne doit pas, pendant deux ans, s’installer dans un cabinet où il pourrait entrer en concurrence directe avec lui et, le cas échéant, avec ses associés, sauf accord notifié au conseil départemental de l’Ordre. À défaut d’accord, ce conseil décide (article R. 4312-87).",
			),
		council: [
			"Le Titulaire et le Remplaçant transmettent chacun le contrat et ses avenants au conseil départemental de l’Ordre auquel ils sont inscrits, dans le mois qui suit leur signature (articles R. 4312-83, L. 4113-9 et L. 4311-28).",
		],
	},
	"70": {
		version: "masseur-kinesitherapeute-2026-12",
		professionName: "masseur-kinésithérapeute",
		purpose:
			"Le remplacement est temporaire et le Remplaçant est inscrit au tableau de l’Ordre des masseurs-kinésithérapeutes (article R. 4321-107).",
		pause:
			"Pendant la durée du remplacement, le Titulaire cesse toute activité de soin, sauf dérogation accordée par le conseil départemental de l’Ordre en raison de circonstances exceptionnelles (article R. 4321-107).",
		independence: [
			"Le remplacement ne constitue pas une mise en gérance du cabinet (articles R. 4321-107 et R. 4321-132).",
		],
		fees: [],
		end: "Le remplacement terminé, le Remplaçant cesse l’activité correspondante et transmet au Titulaire les informations nécessaires à la continuité des soins ainsi que les documents administratifs s’y référant (article R. 4321-108).",
		statementArticle: null,
		installation: (content) =>
			legalRestriction(
				content,
				"Règle applicable : un masseur-kinésithérapeute qui a remplacé un confrère pendant au moins trois mois, consécutifs ou non, ne doit pas, pendant deux ans, s’installer dans un cabinet où il pourrait entrer en concurrence directe avec lui ou avec les masseurs-kinésithérapeutes qui exercent avec lui, sauf accord notifié au conseil départemental de l’Ordre (article R. 4321-130).",
			),
		council: [
			"Le Titulaire indique au préalable à son conseil départemental de l’Ordre le nom et la qualité du Remplaçant, ainsi que les dates et la durée du remplacement (article R. 4321-107).",
			"Le contrat et ses avenants sont communiqués au conseil départemental de l’Ordre dans le mois qui suit leur signature (articles L. 4113-9 et R. 4321-107).",
		],
	},
};

export const professionName = (profession: ContractProfession) =>
	TEMPLATES[profession].professionName;

/** What the contract says of a student who replaces; null when the locum is registered. */
function studentTemplate({
	profession,
	locum,
}: Pick<ContractContent, "profession" | "locum">): StudentTemplate | null {
	if (!isStudent(locum)) return null;
	const { student } = TEMPLATES[profession];
	if (!student) throw new Error("No student replaces in this profession");
	return student;
}

export const templateVersion = (content: Pick<ContractContent, "profession" | "locum">) =>
	(studentTemplate(content) ?? TEMPLATES[content.profession]).version;
/** "étudiant en médecine", or null for someone registered with the Ordre. */
export const studentQuality = (content: Pick<ContractContent, "profession" | "locum">) =>
	studentTemplate(content)?.quality ?? null;

const TO_COMPLETE = "À compléter";

function party(title: string, person: ContractPerson): ContractBlock[] {
	return [
		{ kind: "paragraph", text: title, tone: "strong" },
		{
			kind: "facts",
			facts: [
				{ label: "Nom", value: person.name || TO_COMPLETE },
				{ label: "Numéro RPPS", value: person.rpps || TO_COMPLETE },
				{ label: "Adresse professionnelle", value: person.address || TO_COMPLETE },
				{ label: "Inscription à l’Ordre", value: person.council || TO_COMPLETE },
			],
		},
	];
}

/** A student has neither a number for certain, nor a practice, nor a registration. */
function studentParty(person: ContractPerson, quality: string): ContractBlock[] {
	return [
		{ kind: "paragraph", text: "Le Remplaçant", tone: "strong" },
		{
			kind: "facts",
			facts: [
				{ label: "Nom", value: person.name || TO_COMPLETE },
				{ label: "Qualité", value: `${quality}, titulaire d’une licence de remplacement` },
				{ label: "Licence délivrée par", value: person.council || TO_COMPLETE },
				{
					label: "Dernier jour de la licence",
					value: person.licenceUntil ? frenchDate(person.licenceUntil) : TO_COMPLETE,
				},
				...(person.rpps ? [{ label: "Numéro RPPS", value: person.rpps }] : []),
				{ label: "Adresse", value: person.address || TO_COMPLETE },
			],
		},
	];
}

function feesClause({ terms }: ContractContent, template: Template): ContractBlock[] {
	const collector = terms.collectedBy === "locum" ? "le Remplaçant" : "le Titulaire";
	const other = terms.collectedBy === "locum" ? "au Titulaire" : "au Remplaçant";
	return [
		paragraph(
			`Les honoraires des soins donnés par le Remplaçant sont encaissés par ${collector}. ${percent(terms.retrocessionPercent)} de ces honoraires reviennent au Remplaçant ; le reste revient au Titulaire, en contrepartie des moyens qu’il met à disposition.`,
		),
		...(terms.dailyMinimumCents === null
			? []
			: [
					paragraph(
						`Le Titulaire garantit au Remplaçant au moins ${euros(terms.dailyMinimumCents)} par journée de remplacement, et la moitié de cette somme par demi-journée.`,
					),
				]),
		paragraph(
			terms.travelAllowances === "locum"
				? "Les indemnités de déplacement reviennent en totalité au Remplaçant."
				: "Les indemnités de déplacement sont réparties comme les honoraires.",
		),
		paragraph(
			`Les parties arrêtent le décompte à la fin du remplacement. Celle qui a encaissé les honoraires présente à l’autre les montants nécessaires à sa vérification, sans aucune donnée de patient, et le solde dû ${other} est payé au plus tard ${terms.paymentDays} jours après le dernier jour du remplacement.`,
		),
		...template.fees.map(paragraph),
	];
}

function earlyEnd({ terms }: ContractContent): ContractBlock[] {
	const common = paragraph(
		"Les parties peuvent mettre fin au contrat avant son terme d’un commun accord, constaté par écrit. Si l’une manque gravement à ses obligations, l’autre peut y mettre fin par lettre recommandée avec demande d’avis de réception qui en donne le motif. Les jours déjà effectués restent réglés comme prévu à la clause « Honoraires ».",
	);
	if (terms.noticeDays === null) return [common];
	return [
		common,
		optional(),
		paragraph(
			`Chaque partie peut aussi mettre fin au contrat sans motif, par écrit, en prévenant l’autre au moins ${terms.noticeDays} jours à l’avance.`,
		),
	];
}

/** The articles of the contract, in order. */
function clauses(content: ContractContent, template: Template): Clause[] {
	const { startsOn, endsOn } = daysSpan(content.days);
	const reason = content.terms.absenceReason;
	const student = studentTemplate(content);
	return [
		{
			title: "Objet",
			blocks: [
				...(reason
					? [
							paragraph(
								`Le Titulaire est momentanément indisponible pour le motif suivant : ${ABSENCE[reason]}.`,
							),
						]
					: []),
				paragraph(
					`Le Titulaire confie au Remplaçant, pour les seuls jours fixés ci-dessous, les soins aux patients qui s’adressent à son cabinet. ${(student ?? template).purpose}`,
				),
				...(student ? [paragraph(student.authorisation)] : []),
				paragraph(
					"Le Remplaçant exerce pour son propre compte. Ce contrat ne crée entre les parties ni lien de subordination, ni société, ni cession de patientèle, et le Remplaçant ne peut pas le céder à un tiers.",
				),
			],
		},
		{
			title: "Jours et lieu",
			blocks: [
				paragraph(
					startsOn === endsOn
						? `Le remplacement a lieu le ${frenchDate(startsOn)}, pour ${dayCount(content.days)} :`
						: `Le remplacement compte ${dayCount(content.days)}, entre le ${frenchDate(startsOn)} et le ${frenchDate(endsOn)} :`,
				),
				{ kind: "list", items: daysByMonth(content.days) },
				paragraph("Une date n’est ajoutée ou déplacée que par un avenant signé des deux parties."),
				paragraph(`Lieu du remplacement : ${content.place}`),
			],
		},
		{ title: "Arrêt d’activité du Titulaire", blocks: [paragraph(template.pause)] },
		{
			title: "Locaux et matériel",
			blocks: [
				paragraph(
					`Le Titulaire met à la disposition du Remplaçant, en bon état de marche : ${content.terms.equipment}`,
				),
				paragraph(
					"Le Remplaçant en prend soin, ne s’en sert que pour ce remplacement et les rend le dernier jour dans l’état où il les a reçus, hors usure normale.",
				),
			],
		},
		{
			title: "Indépendance professionnelle",
			blocks: [
				paragraph(
					"Le Remplaçant prend seul ses décisions de soin et en répond. Il respecte les règles de sa profession, le secret professionnel et le libre choix des patients.",
				),
				...template.independence.map(paragraph),
			],
		},
		{
			title: "Assurance et charges",
			blocks: [
				paragraph(
					"Chaque partie déclare être assurée pour sa responsabilité civile professionnelle pendant tout le remplacement et en remet l’attestation à l’autre si elle la demande. Chacune déclare ses revenus et paie elle-même ses impôts et ses cotisations sociales.",
				),
			],
		},
		{ title: "Honoraires", blocks: feesClause(content, template) },
		{ title: "Fin du remplacement et continuité des soins", blocks: [paragraph(template.end)] },
		{ title: "Fin anticipée", blocks: earlyEnd(content) },
		{ title: "Installation après le remplacement", blocks: template.installation(content) },
		{
			title: "Conciliation",
			blocks: [
				paragraph(
					"Avant de saisir un tribunal d’un différend né de ce contrat, les parties demandent au conseil départemental de l’Ordre de les concilier.",
				),
			],
		},
		{
			title: "Attestation sur l’honneur",
			blocks: [
				paragraph(
					`Les parties attestent sur l’honneur n’avoir conclu, à propos de ce remplacement, aucune contre-lettre ni aucun avenant qui ne soit communiqué au conseil départemental de l’Ordre${template.statementArticle ? ` (article ${template.statementArticle})` : ""}.`,
				),
			],
		},
		{
			title: "Communication à l’Ordre",
			blocks: [...template.council, student ? BEFORE_FIRST_DAY_STUDENT : BEFORE_FIRST_DAY].map(
				paragraph,
			),
		},
	];
}

/** The printed contract (or amendment) of these parties, before any typography. */
export function contractBlocks(content: ContractContent): ContractBlock[] {
	const template = TEMPLATES[content.profession];
	const { amends } = content;
	const quality = studentQuality(content);
	return [
		...(amends
			? [
					paragraph(
						`Cet avenant modifie le contrat de remplacement de référence ${amends.reference}, signé le ${frenchDate(amends.signedOn)}. À compter de sa signature par les deux parties, les clauses ci-dessous remplacent celles de ce contrat.`,
					),
				]
			: []),
		{ kind: "heading", text: "Parties" },
		...party("Le Titulaire, praticien remplacé", content.replaced),
		...(quality ? studentParty(content.locum, quality) : party("Le Remplaçant", content.locum)),
		paragraph(
			"« Titulaire » et « Remplaçant » désignent les deux parties quel que soit leur genre. Les articles cités sont ceux du code de la santé publique, sauf mention contraire.",
		),
		...clauses(content, template).flatMap((clause, index): ContractBlock[] => [
			{ kind: "heading", text: `${index + 1}. ${clause.title}` },
			...clause.blocks,
		]),
	];
}
