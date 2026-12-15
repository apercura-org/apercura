import { BookletSearch, CheckIcon } from "@apercura/ui";
import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { SpecimenPage } from "~/components/specimen-page";
import { marketOf } from "~/i18n/locales";
import { getPathname, Link } from "~/i18n/navigation";
import { routing } from "~/i18n/routing";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { pageMetadata } from "~/lib/seo";

const STEPS = ["find", "verify", "complete"] as const;

export async function generateMetadata({ params }: PageProps<"/[locale]/pro">): Promise<Metadata> {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const t = await getTranslations({ locale, namespace: "Metadata" });
	return pageMetadata({
		locale,
		href: "/pro",
		title: t("proTitle"),
		description: t("proDescription"),
		indexable: true,
	});
}

export default async function ProPage({ params }: PageProps<"/[locale]/pro">) {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	setRequestLocale(locale);

	const t = await getTranslations({ locale, namespace: "ProPage" });

	const tLocum = await getTranslations({ locale, namespace: "Retrocession.promo" });

	const tMeta = await getTranslations({ locale, namespace: "Metadata" });

	return (
		<>
			<PageGraph
				locale={locale}
				href="/pro"
				name={tMeta("proTitle")}
				description={tMeta("proDescription")}
			/>
			<SiteHeader locale={locale} href="/pro" />
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				<PageFrame title={t("title")} lead={t("lead")}>
					<BookletSearch
						className="max-w-3xl"
						action={getPathname({ href: "/recherche", locale })}
						label={t("search.label")}
						submitLabel={t("search.submit")}
						fields={[{ name: "quoi", label: t("search.field"), hint: t("search.hint") }]}
					/>
					<section aria-labelledby="steps-heading" className={rhythm.section}>
						<h2 id="steps-heading" className={sectionTitle}>
							{t("stepsHeading")}
						</h2>
						<ol className="flex flex-col gap-6">
							{STEPS.map((step, index) => (
								<li key={step} className="flex gap-4 sm:gap-6">
									<span
										aria-hidden="true"
										className="w-8 shrink-0 font-body text-title font-medium text-ink-muted tabular"
									>
										{index + 1}
									</span>
									<div className={rhythm.group}>
										<h3 className="type-subtitle text-ink">{t(`steps.${step}.title`)}</h3>
										<p className="max-w-[65ch] text-body text-ink">
											{t(`steps.${step}.description`)}
										</p>
									</div>
								</li>
							))}
						</ol>
						{/* What claiming gives, told here rather than on every practitioner's page. */}
						<div className="flex max-w-[65ch] flex-col gap-2">
							<p className="text-body text-ink">{t("benefitsIntro")}</p>
							<ul className="flex flex-col gap-1.5">
								{(t.raw("benefits") as string[]).map((benefit) => (
									<li key={benefit} className="flex items-baseline gap-2 text-body text-ink">
										<CheckIcon className="size-4 shrink-0 translate-y-0.5" />
										<span>{benefit}</span>
									</li>
								))}
							</ul>
						</div>
					</section>

					<section aria-labelledby="sample-heading" className={rhythm.section}>
						<div className={rhythm.group}>
							<h2 id="sample-heading" className={sectionTitle}>
								{t("sampleHeading")}
							</h2>
							<p className="text-meta text-ink-muted">{t("sampleNote")}</p>
						</div>
						<SpecimenPage locale={locale} />
					</section>

					<section aria-labelledby="facts-heading" className={`${rhythm.group} max-w-[65ch]`}>
						<h2 id="facts-heading" className={sectionTitle}>
							{t("factsHeading")}
						</h2>
						<p className="text-body text-ink">{t("facts")}</p>
					</section>

					{/* The calculator follows French contracts: France's page only. */}
					{marketOf(locale) === "FR" ? (
						<section aria-labelledby="locum-heading" className={`${rhythm.group} max-w-[65ch]`}>
							<h2 id="locum-heading" className={sectionTitle}>
								{tLocum("heading")}
							</h2>
							<p className="text-body text-ink">{tLocum("body")}</p>
							<p>
								<Link
									href="/remplacement/calcul-retrocession"
									className={`link ${standaloneLink} text-body`}
								>
									{tLocum("link")}
								</Link>
							</p>
						</section>
					) : null}
				</PageFrame>
			</main>
			<SiteFooter locale={locale} />
		</>
	);
}
