import {
	buttonClass,
	CodeIcon,
	EyeOffIcon,
	HeartIcon,
	type IconProps,
	LockIcon,
	ServerIcon,
} from "@apercura/ui";
import NextLink from "next/link";
import { getTranslations } from "next-intl/server";
import type { ComponentType } from "react";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { marketPhoneReach } from "~/lib/phone-reach";
import { getPillars, type Pillar } from "~/lib/pillars";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { getPhoneCoverage } from "~/server/queries/hubs";
import { iconWell } from "./home-tiles";
import { SampleStamp } from "./sample-stamp";

/*
 * The sections of the home that tell what Apercura is, the same for every market: how it works
 * beside the sample stamp, the five commitments, and the closing band for practitioners.
 */

/** The three steps of a visit, in order. The second reads the sample stamp beside them. */
const STEPS = ["search", "page", "contact"] as const;

/**
 * How it works: three numbered steps, beside the sample stamp (a page as the register fills it).
 * The last step says "call" only as far as the market's pages have phones (`marketPhoneReach`):
 * where few or none do, it points to the address and the way there.
 */
export async function HomeHowItWorks({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const phones = marketPhoneReach(await getPhoneCoverage(marketOf(locale)));
	const title = {
		search: t("howItWorks.search.title"),
		page: t("howItWorks.page.title"),
		contact: t("howItWorks.contact.title", { phones }),
	};
	const body = {
		search: t("howItWorks.search.body"),
		// The market's own words on what its pages hold before they are claimed.
		page: t("specimen.intro"),
		contact: t("howItWorks.contact.body", { phones }),
	};
	return (
		<section
			aria-labelledby="specimen-heading"
			className="grid items-center gap-10 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16"
		>
			<div className="flex flex-col gap-6">
				<h2 id="specimen-heading" className={sectionTitle}>
					{t("howItWorks.heading")}
				</h2>
				<ol className="flex flex-col gap-6">
					{STEPS.map((step, index) => (
						<li key={step} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4">
							{/* The list numbers the steps for assistive technology; this is its print. */}
							<span
								aria-hidden="true"
								className="flex size-11 items-center justify-center rounded-full border border-field-edge type-subtitle tabular text-ink"
							>
								{index + 1}
							</span>
							<div className="flex max-w-[60ch] flex-col gap-1 pt-2">
								<h3 className="type-subtitle text-ink">{title[step]}</h3>
								<p className="text-body text-ink-muted">{body[step]}</p>
							</div>
						</li>
					))}
				</ol>
			</div>
			<SampleStamp locale={locale} />
		</section>
	);
}

const PILLAR_ICONS: Readonly<Record<Pillar["key"], ComponentType<IconProps>>> = {
	free: HeartIcon,
	openSource: CodeIcon,
	hostedInFrance: LockIcon,
	encrypted: LockIcon,
	noTracking: EyeOffIcon,
	selfHostable: ServerIcon,
};

/** The five commitments, a row of icon, title and text (three, then two, on a wide screen). */
export async function HomePillars({
	locale,
	hdsHost,
}: {
	locale: Locale;
	hdsHost: string | null | undefined;
}) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	return (
		<section aria-labelledby="pillars-heading" className="flex flex-col gap-6">
			<h2 id="pillars-heading" className={sectionTitle}>
				{t("pillarsHeading")}
			</h2>
			<ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
				{getPillars(hdsHost).map((pillar) => {
					const Icon = PILLAR_ICONS[pillar.key];
					return (
						<li key={pillar.key} className="flex flex-col gap-3">
							<span className={iconWell}>
								<Icon className="size-6" />
							</span>
							<div className={rhythm.group}>
								<h3 className="text-body font-semibold text-ink">
									{t(`pillars.${pillar.key}.title`)}
								</h3>
								<p className="text-meta text-ink-muted">
									{pillar.key === "hostedInFrance"
										? t("pillars.hostedInFrance.description", { host: pillar.host })
										: t(`pillars.${pillar.key}.description`)}
								</p>
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

/**
 * The closing band for practitioners: the muted ground in the container's corners, a short
 * pitch and a secondary button. Never the accent: the hero's search is the page's one accent
 * action. On the muted band the button takes the plain surface and the emphasised edge
 * (its hover and press overlays unchanged), so it does not fade into the band.
 */
export async function HomeProBand({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	return (
		<section
			aria-labelledby="pro-heading"
			className="flex flex-col gap-6 rounded-panel bg-paper-shade px-6 py-8 sm:px-8 md:flex-row md:items-center md:justify-between md:gap-10 md:px-10 md:py-10"
		>
			<div className={`${rhythm.group} max-w-[60ch]`}>
				<h2 id="pro-heading" className={sectionTitle}>
					{t("pro.heading")}
				</h2>
				<p className="text-body text-ink">{t("pro.body")}</p>
			</div>
			<NextLink
				href={getPathname({ href: "/pro", locale })}
				className={`${buttonClass("ink", "lg")} shrink-0 border border-field-edge bg-paper px-6 no-underline`}
			>
				{t("pro.cta")}
			</NextLink>
		</section>
	);
}
