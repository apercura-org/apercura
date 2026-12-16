import { getTranslations } from "next-intl/server";
import { PageSection } from "~/components/page-frame";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { standaloneLink } from "~/lib/rhythm";

/** The way from a replacement to its contract. */
export async function ContractLink({
	locale,
	engagementId,
}: {
	locale: Locale;
	engagementId: string;
}) {
	const t = await getTranslations({ locale, namespace: "LocumContract.pro" });
	return (
		<PageSection id="locum-contract" title={t("linkHeading")} intro={t("linkBody")}>
			<p>
				<Link
					href={{
						pathname: "/pro/remplacements/engagements/[id]/contrat",
						params: { id: engagementId },
					}}
					className={`link ${standaloneLink} text-body`}
				>
					{t("link")}
				</Link>
			</p>
		</PageSection>
	);
}
