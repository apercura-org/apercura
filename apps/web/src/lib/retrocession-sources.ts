import type { GuideSource } from "./guides/guide";

/**
 * The official pages behind the facts of the locum fee split calculator (`Retrocession.page`),
 * in the order the page states them. A change to a fact starts here: read the page again, then
 * move its date.
 */
export const RETROCESSION_SOURCES: readonly GuideSource[] = [
	{
		title:
			"Régime de TVA applicable aux rétrocessions d’honoraires effectuées entre deux professionnels de santé dans le cadre d’un contrat de remplacement (BOI-RES-TVA-000056)",
		url: "https://bofip.impots.gouv.fr/bofip/12016-PGP.html",
		publisher: "BOFiP-Impôts",
		checkedAt: "2026-12-15",
	},
	{
		title:
			"Modèle de contrat de remplacement en exercice libéral, par un médecin (articles 6 et 7)",
		url: "https://www.conseil-national.medecin.fr/sites/default/files/cnom_rempl_medecin.pdf",
		publisher: "Conseil national de l’Ordre des médecins",
		checkedAt: "2026-12-15",
	},
	{
		title: "Contrat type de remplacement, remplaçant libéral (article 6)",
		url: "https://valdoise.ordremk.fr/files/2022/10/Contrat-type-de-remplacement_Liberal_05-05-2021_.pdf",
		publisher: "Ordre des masseurs-kinésithérapeutes, conseil départemental du Val-d’Oise",
		checkedAt: "2026-12-15",
	},
	{
		title: "BNC, nature des recettes : rétrocessions (BOI-BNC-BASE-20-20, § 70 et 80)",
		url: "https://bofip.impots.gouv.fr/bofip/4650-PGP.html",
		publisher: "BOFiP-Impôts",
		checkedAt: "2026-12-15",
	},
	{
		title:
			"Déclaration des commissions, courtages, vacations, honoraires : seuil de déclaration (BOI-BIC-DECLA-30-70-20, § 140)",
		url: "https://bofip.impots.gouv.fr/bofip/8661-PGP.html",
		publisher: "BOFiP-Impôts",
		checkedAt: "2026-12-15",
	},
	{
		title: "Déclaration d’honoraires ou de commissions",
		url: "https://entreprendre.service-public.gouv.fr/vosdroits/F31431",
		publisher: "Entreprendre.Service-Public",
		checkedAt: "2026-12-15",
	},
	{
		title: "BNC, déclaration contrôlée : obligations comptables (BOI-BNC-DECLA-10-20, § 180)",
		url: "https://bofip.impots.gouv.fr/bofip/4809-PGP.html",
		publisher: "BOFiP-Impôts",
		checkedAt: "2026-12-15",
	},
];
