import { Stamp, StampFoot, StampState } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { homeSamples } from "~/lib/home-samples";
import { getTaxonomyLabels } from "~/lib/labels";

/**
 * One sample stamp, as every unclaimed page of the market appears (a practitioner, a practice or
 * a facility, as its directory lists them): fictitious, and labelled so.
 */
export async function SampleStamp({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "Practitioner" });
	const labels = await getTaxonomyLabels(locale);
	const sample = homeSamples(locale).find((item) => item.status === "unclaimed");
	if (!sample) return null;
	return (
		<figure aria-labelledby="sample-stamp" className="flex flex-col gap-2">
			<figcaption id="sample-stamp" className="text-meta text-ink-muted">
				{t("specimen")}
			</figcaption>
			<Stamp ink="outlined">
				<div className="flex flex-col gap-1 px-4 pt-3 pb-3">
					<p className="type-subtitle">{sample.name}</p>
					<p className="text-meta">{labels.occupation(sample.listing, sample.gender)}</p>
					<p className="text-meta">{sample.address}</p>
				</div>
				<StampFoot>
					<span>
						<span className="me-1.5">{t("rpps")}</span>
						<span>{sample.identifier}</span>
					</span>
					<StampState>{t(`status.${sample.status}`)}</StampState>
				</StampFoot>
			</Stamp>
		</figure>
	);
}
