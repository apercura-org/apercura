import type { LocumParty } from "@apercura/core/locum";
import { getTranslations } from "next-intl/server";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import type { PRO_ROUTES } from "~/lib/pro-routes";

/** The two sides of someone who replaces and is replaced: which one the page is about. */
export async function StatementSidesNav({
	locale,
	pathname,
	sides,
	current,
}: {
	locale: Locale;
	pathname: typeof PRO_ROUTES.locumStatements | typeof PRO_ROUTES.locumBilling;
	sides: readonly LocumParty[];
	current: LocumParty;
}) {
	if (sides.length < 2) return null;
	const t = await getTranslations({ locale, namespace: "Locum" });
	return (
		<nav aria-label={t("hub.sidesLabel")}>
			<ul className="flex flex-wrap gap-3">
				{sides.map((side) => (
					<li key={side}>
						<Link
							href={{ pathname, query: { cote: side === "locum" ? "remplacant" : "cabinet" } }}
							aria-current={side === current ? "page" : undefined}
							className="inline-flex min-h-11 items-center rounded-field border border-rule-soft px-4 py-2 text-ink no-underline hover:border-ink aria-[current]:border-2 aria-[current]:border-ink aria-[current]:font-semibold"
						>
							{t(`statements.sides.${side}`)}
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
