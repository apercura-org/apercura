import { getTranslations } from "next-intl/server";
import { PageViewBeacon } from "~/components/page-view-beacon";
import { TextLink } from "~/components/text-link";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/**
 * What concerns the practitioner rather than the patient, after the facts, kept quiet: one line
 * with the claim (a text link: the accent is the patient's next step), then small muted links to
 * the contact path, the removal request and the error report. Claimed: who manages the page. A
 * claimed page also counts its views for its owner (an empty beacon, no cookie:
 * ~/server/stats/page-views.ts). What claiming gives is told on the practitioners' page (/pro).
 */
export async function OwnerCard({
	locale,
	claimed,
	rpps,
	slug,
	practitionerId,
}: {
	locale: Locale;
	claimed: boolean;
	rpps: string;
	slug: string;
	practitionerId: number;
}) {
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const path = (href: Parameters<typeof getPathname>[0]["href"]) => getPathname({ href, locale });
	const small = `${standaloneLink} text-meta`;
	return (
		<div className={rhythm.group}>
			{claimed ? (
				<p className="text-body text-ink">{t("claim.claimedBody")}</p>
			) : (
				<p className="text-body text-ink">
					{t("claim.heading")}{" "}
					{t.rich("claim.line", {
						link: (chunks) => (
							<TextLink href={path({ pathname: "/pro/revendiquer", query: { rpps } })}>
								{chunks}
							</TextLink>
						),
					})}
				</p>
			)}
			<ul className="flex flex-wrap gap-x-6">
				{claimed ? null : (
					<li>
						<TextLink
							href={path({ pathname: "/praticien/[slug]/c-est-moi", params: { slug } })}
							tone="muted"
							className={small}
						>
							{t("claim.contactLink")}
						</TextLink>
					</li>
				)}
				<li>
					<TextLink
						href={path({ pathname: "/praticien/[slug]/retrait", params: { slug } })}
						tone="muted"
						className={small}
					>
						{t("claim.optOutShort")}
					</TextLink>
				</li>
				<li>
					<TextLink
						href={path({ pathname: "/praticien/[slug]/signaler", params: { slug } })}
						tone="muted"
						className={small}
					>
						{t("report.link")}
					</TextLink>
				</li>
			</ul>
			{claimed ? <PageViewBeacon practitionerId={practitionerId} /> : null}
		</div>
	);
}
