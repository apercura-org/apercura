import { useTranslations } from "next-intl";

/** The roles an owner can give. */
export const ROLES = ["practitioner", "assistant"] as const;
export type Role = (typeof ROLES)[number];

/** Whose team it is: a practice's, or an establishment's (FEATURE_STRUCTURES). */
export type TeamKind = "practice" | "structure";

/**
 * The roles an owner can give in that team. An establishment has secretaries only when it may run
 * agendas (`agendas`): there is nothing else for them to do.
 */
export const rolesOf = (kind: TeamKind, agendas = false): readonly Role[] =>
	kind === "structure" && !agendas ? ["practitioner"] : ROLES;

/** A role's name: who manages an establishment's page is not its practitioner. */
export function useRoleName(kind: TeamKind) {
	const t = useTranslations("Team");
	const tRoles = useTranslations("auth.roles");
	const tAgendas = useTranslations("StructureAgendas.team");
	return (role: "owner" | Role) => {
		if (kind !== "structure" || role === "owner") return tRoles(role);
		return role === "assistant" ? tAgendas("secretary") : t("structure.manager");
	};
}

export type TeamResult = { tone: "success" | "error"; text: string } | null;

/** What each role can do: the role over its description on a phone, beside it from 640 px. */
export function TeamRoles({
	kind,
	agendas = false,
	replacements,
}: {
	kind: TeamKind;
	/** The establishment runs agendas. */
	agendas?: boolean;
	/** The practice offers replacements. */
	replacements: boolean;
}) {
	const t = useTranslations("Team");
	const tAgendas = useTranslations("StructureAgendas.team");
	const can = (role: "owner" | Role) => {
		if (kind !== "structure") return t(`roles.${role}`);
		if (agendas) return tAgendas(`can.${role}`);
		return t(role === "owner" ? "structure.ownerCan" : "structure.managerCan");
	};
	const roleName = useRoleName(kind);
	return (
		<section aria-labelledby="team-roles" className="flex flex-col gap-4">
			<h2 id="team-roles" className="type-title text-ink">
				{t("roles.heading")}
			</h2>
			<dl className="grid max-w-3xl gap-x-6 gap-y-4 sm:grid-cols-[10rem_1fr]">
				{(["owner", ...rolesOf(kind, agendas)] as const).map((item) => (
					<div key={item} className="flex flex-col gap-1 sm:contents">
						<dt className="font-display text-meta font-semibold text-ink">{roleName(item)}</dt>
						<dd className="text-body text-ink">{can(item)}</dd>
					</div>
				))}
			</dl>
			{replacements ? <p className="max-w-3xl text-body text-ink">{t("roles.locum")}</p> : null}
		</section>
	);
}
