import { useTranslations } from "next-intl";

/** The roles an owner can give. */
export const ROLES = ["practitioner", "assistant"] as const;
export type Role = (typeof ROLES)[number];

/** Whose team it is: a practice's, or an establishment's (FEATURE_STRUCTURES). */
export type TeamKind = "practice" | "structure";

/** The roles an owner can give in that team: an establishment has no agenda to keep. */
export const rolesOf = (kind: TeamKind): readonly Role[] =>
	kind === "structure" ? ["practitioner"] : ROLES;

/** A role's name: who manages an establishment's page is not its practitioner. */
export function useRoleName(kind: TeamKind) {
	const t = useTranslations("Team");
	const tRoles = useTranslations("auth.roles");
	return (role: "owner" | Role) =>
		kind === "structure" && role !== "owner" ? t("structure.manager") : tRoles(role);
}

export type TeamResult = { tone: "success" | "error"; text: string } | null;

/** What each role can do: the role over its description on a phone, beside it from 640 px. */
export function TeamRoles({
	kind,
	replacements,
}: {
	kind: TeamKind;
	/** The practice offers replacements. */
	replacements: boolean;
}) {
	const t = useTranslations("Team");
	const roleName = useRoleName(kind);
	return (
		<section aria-labelledby="team-roles" className="flex flex-col gap-4">
			<h2 id="team-roles" className="type-title text-ink">
				{t("roles.heading")}
			</h2>
			<dl className="grid max-w-3xl gap-x-6 gap-y-4 sm:grid-cols-[10rem_1fr]">
				{(["owner", ...rolesOf(kind)] as const).map((item) => (
					<div key={item} className="flex flex-col gap-1 sm:contents">
						<dt className="font-display text-meta font-semibold text-ink">{roleName(item)}</dt>
						<dd className="text-body text-ink">
							{kind === "structure"
								? t(item === "owner" ? "structure.ownerCan" : "structure.managerCan")
								: t(`roles.${item}`)}
						</dd>
					</div>
				))}
			</dl>
			{replacements ? <p className="max-w-3xl text-body text-ink">{t("roles.locum")}</p> : null}
		</section>
	);
}
