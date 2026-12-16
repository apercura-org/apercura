import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageSection } from "~/components/page-frame";
import { PracticeConversations } from "~/components/pro/locum/conversations";
import { FavouriteLocums } from "~/components/pro/locum/favourites";
import { LocumTabs } from "~/components/pro/locum/locum-tabs";
import { PracticeMissions } from "~/components/pro/locum/practice-missions";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { locumPractice } from "~/server/locum/practice";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.hub" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The two sides of a replacement, as the address names them (`?cote=`). */
const SIDES = { locum: "remplacant", practice: "cabinet" } as const;
type Side = keyof typeof SIDES;

async function Hub({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.hub" });
	const { practices } = await getProContext(access.session.user.id);
	const practice = locumPractice(practices);
	const { standing, profile } = await caller.locum.profile.get();
	const labels = await locumLabels(locale);
	const sides: Side[] = [
		// Without a standing any more, what was agreed before stays in reach.
		...(standing || profile ? (["locum"] as const) : []),
		...(practice ? (["practice"] as const) : []),
	];
	const active = standing !== null && profile?.active === true;
	const asked = (await searchParams).cote;
	const side =
		sides.find((item) => SIDES[item] === asked) ??
		// Without a choice: the side the person already works on.
		(sides.includes("locum") && active ? "locum" : sides.at(-1));

	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={t("lead")}
		>
			{!side ? (
				<EmptyState
					title={t("notEligible.title")}
					description={t("notEligible.body")}
					action={
						<div className="flex flex-wrap justify-center gap-3">
							<Link href={PRO_ROUTES.locumLicence} className={buttonClass("ink")}>
								{t("notEligible.licence")}
							</Link>
							<Link href={PRO_ROUTES.home} className={buttonClass("ink")}>
								{t("notEligible.action")}
							</Link>
						</div>
					}
				/>
			) : (
				<>
					{sides.length > 1 ? (
						<nav aria-label={t("sidesLabel")}>
							<ul className="grid gap-3 sm:grid-cols-2">
								{sides.map((item) => (
									<li key={item} className="flex">
										<Link
											href={{ pathname: "/pro/remplacements", query: { cote: SIDES[item] } }}
											aria-current={item === side ? "true" : undefined}
											className="group flex w-full flex-col gap-1 rounded-field border border-rule-soft px-4 py-3 text-ink no-underline hover:border-ink aria-[current]:border-2 aria-[current]:border-ink"
										>
											<span className="flex flex-wrap items-baseline justify-between gap-x-3">
												<span className="type-subtitle">{t(`sides.${item}.title`)}</span>
												{item === side ? (
													<span className="text-meta font-semibold">{t("shown")}</span>
												) : null}
											</span>
											<span className="text-meta text-ink-muted">{t(`sides.${item}.body`)}</span>
										</Link>
									</li>
								))}
							</ul>
						</nav>
					) : null}
					<p>
						<Link
							href={{ pathname: PRO_ROUTES.locumStatements, query: { cote: SIDES[side] } }}
							className={`link ${standaloneLink}`}
						>
							{t("statements")}
						</Link>
					</p>
					{side === "practice" && practice ? (
						<PageSection
							id="locum-practice"
							title={t("practice.heading")}
							intro={t("practice.intro")}
						>
							<div>
								<Link href={PRO_ROUTES.locumNewMission} className={buttonClass("stamp")}>
									{t("practice.offer")}
								</Link>
							</div>
							<PracticeMissions
								organizationId={practice.organizationId}
								labels={labels}
								headingId="locum-practice"
							/>
							<div className="flex flex-col gap-10 pt-6">
								<PracticeConversations organizationId={practice.organizationId} />
								<FavouriteLocums organizationId={practice.organizationId} labels={labels} />
							</div>
						</PageSection>
					) : null}
					{side === "locum" ? (
						<PageSection
							id="locum-person"
							title={t("locum.heading")}
							intro={t(standing ? (active ? "locum.intro" : "locum.inactive") : "locum.noStanding")}
						>
							<div className="flex flex-wrap gap-3">
								{standing ? (
									<Link
										href={PRO_ROUTES.locumProfile}
										className={buttonClass(active ? "ink" : "stamp")}
									>
										{profile ? t("locum.editProfile") : t("locum.activate")}
									</Link>
								) : null}
								{active ? (
									<Link href={PRO_ROUTES.locumAvailability} className={buttonClass("ink")}>
										{t("locum.availability")}
									</Link>
								) : null}
								{standing && !standing.licence ? null : (
									<Link href={PRO_ROUTES.locumLicence} className={buttonClass("ink")}>
										{t("locum.licence")}
									</Link>
								)}
							</div>
							{profile ? (
								<LocumTabs
									// The search starts again from a base that was just changed.
									key={`${profile.town?.id}:${profile.travelRadiusKm}`}
									labels={labels}
									base={profile.town}
									radiusKm={profile.travelRadiusKm}
									active={active}
									unlisted={standing !== null && !profile.findable}
								/>
							) : null}
						</PageSection>
					) : null}
				</>
			)}
		</ProShell>
	);
}

export default async function LocumPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Hub locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
