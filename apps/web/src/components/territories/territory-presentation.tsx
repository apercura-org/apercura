import { formatPhoneFr } from "@apercura/core";
import { getTranslations } from "next-intl/server";
import { TextLink } from "~/components/text-link";
import type { Locale } from "~/i18n/routing";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { TerritoryText } from "./territory-text";

export interface TerritoryPresentationProps {
	locale: Locale;
	name: string;
	introduction: string | null;
	logoUrl: string | null;
	website: string | null;
	contactName: string | null;
	contactEmail: string | null;
	contactPhone: string | null;
}

/**
 * What a territory wrote about itself: its logo, its text, its site and its contact. The same on
 * the public page, in its editors' preview and before the administrator who approves it.
 */
export async function TerritoryPresentation({
	locale,
	name,
	introduction,
	logoUrl,
	website,
	contactName,
	contactEmail,
	contactPhone,
}: TerritoryPresentationProps) {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	return (
		<div className={rhythm.blocks}>
			{logoUrl ? (
				// biome-ignore lint/performance/noImgElement: a small re-encoded WebP from our storage.
				<img
					src={logoUrl}
					alt={t("logo", { name })}
					className="max-h-24 w-auto max-w-full self-start rounded-field"
				/>
			) : null}
			{introduction ? <TerritoryText text={introduction} /> : null}
			{contactName || contactEmail || contactPhone || website ? (
				<div className={rhythm.group}>
					<h3 className="type-subtitle text-ink">{t("contact")}</h3>
					{contactName ? (
						<p lang="fr" className="break-words text-body text-ink">
							{contactName}
						</p>
					) : null}
					<ul className="flex flex-col text-body">
						{contactEmail ? (
							<li>
								<TextLink href={`mailto:${contactEmail}`} className={`${standaloneLink} break-all`}>
									{contactEmail}
								</TextLink>
							</li>
						) : null}
						{contactPhone ? (
							<li>
								<TextLink href={`tel:${contactPhone}`} className={`${standaloneLink} tabular`}>
									{formatPhoneFr(contactPhone)}
								</TextLink>
							</li>
						) : null}
						{website ? (
							<li>
								<TextLink
									href={website}
									rel="nofollow noopener"
									externalLabel={tSite("externalLink")}
									className={standaloneLink}
								>
									{t("website")}
								</TextLink>
							</li>
						) : null}
					</ul>
				</div>
			) : null}
		</div>
	);
}
