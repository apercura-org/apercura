import { useTranslations } from "next-intl";

/** The roles an owner can give. */
export const ROLES = ["practitioner", "assistant"] as const;
export type Role = (typeof ROLES)[number];

export type TeamResult = { tone: "success" | "error"; text: string } | null;

/** What each role can do: the role over its description on a phone, beside it from 640 px. */
export function TeamRoles({
	replacements,
}: {
	/** The practice offers replacements. */ replacements: boolean;
}) {
	const t = useTranslations("Team");
	const tRoles = useTranslations("auth.roles");
	return (
		<section aria-labelledby="team-roles" className="flex flex-col gap-4">
			<h2 id="team-roles" className="type-title text-ink">
				{t("roles.heading")}
			</h2>
			<dl className="grid max-w-3xl gap-x-6 gap-y-4 sm:grid-cols-[10rem_1fr]">
				{(["owner", "practitioner", "assistant"] as const).map((item) => (
					<div key={item} className="flex flex-col gap-1 sm:contents">
						<dt className="font-display text-meta font-semibold text-ink">{tRoles(item)}</dt>
						<dd className="text-body text-ink">{t(`roles.${item}`)}</dd>
					</div>
				))}
			</dl>
			{replacements ? <p className="max-w-3xl text-body text-ink">{t("roles.locum")}</p> : null}
		</section>
	);
}
