import { formatPersonName } from "@apercura/core";
import {
	Badge,
	buttonClass,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
} from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { marketOf } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { ORGANIZATION_ROLES, type OrganizationRole } from "~/server/auth/access";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { getProContext } from "~/server/pro-context";
import { TERRITORY_ROLE } from "~/server/territories/config";
import { caller } from "~/trpc/server";

// Personal, per-request pages: they read the session and may redirect, so they
// are never part of an instant (prefetched) navigation.
export const instant = false;

type Props = PageProps<"/[locale]/pro/tableau-de-bord">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "auth.metadata" });
	return { title: t("home"), robots: NO_INDEX };
}

const isRole = (value: string): value is OrganizationRole =>
	(ORGANIZATION_ROLES as string[]).includes(value);

async function Home({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "auth.app" });
	const tRoles = await getTranslations({ locale, namespace: "auth.roles" });
	const tClaim = await getTranslations({ locale, namespace: "Claim" });
	const tTeam = await getTranslations({ locale, namespace: "Team" });
	const labels = await getTaxonomyLabels(locale);
	// Who writes a territory's page is no member of a practice: its page is in the menu.
	const memberships = (await caller.account.memberships()).filter(
		(item) => item.role !== TERRITORY_ROLE,
	);
	const invitations = await caller.team.mine();
	const claims = await caller.claims.mine();
	const liveClaims = claims.filter(
		(claim) => claim.status === "open" || claim.status === "in_review",
	);
	const { pages, practice, structures } = await getProContext(access.session.user.id);
	const isStructure = (organizationId: string | null) =>
		structures.some((structure) => structure.organizationId === organizationId);
	const verified = claims.filter((claim) => claim.status === "verified" && claim.ownerOrgId);
	const ownedPage = verified.find((claim) => !isStructure(claim.ownerOrgId));
	const ownedPages = [
		...(ownedPage ? [ownedPage] : []),
		...verified.filter((claim) => isStructure(claim.ownerOrgId)),
	];
	// The page this person may edit (owner or practitioner of its practice): its statistics.
	const editable = pages[0];
	const stats = editable
		? await caller.stats.page({ organizationId: editable.organizationId }).catch(() => null)
		: null;

	return (
		<ProShell
			locale={locale}
			current={PRO_ROUTES.home}
			title={t("title")}
			lead={t("lead", { email: access.session.user.email })}
		>
			<section aria-labelledby="home-practices" className="flex flex-col gap-5">
				<h2 id="home-practices" className="type-title text-ink">
					{t("practicesHeading")}
				</h2>
				{memberships.length > 0 ? (
					<DataTable aria-labelledby="home-practices">
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.practice")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.role")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{memberships.map((item) => (
								<DataTableRow key={item.organizationId}>
									<DataTableCell>{item.name}</DataTableCell>
									<DataTableCell>
										{item.role
											.split(",")
											.map((role) => role.trim())
											.filter(isRole)
											.map((role) =>
												role !== "owner" && isStructure(item.organizationId)
													? tTeam("structure.manager")
													: tRoles(role),
											)
											.join(", ")}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				) : (
					<EmptyState
						title={t("emptyTitle")}
						description={t("emptyBody")}
						action={
							<Link href="/pro" className={buttonClass("ink")}>
								{t("emptyAction")}
							</Link>
						}
					/>
				)}
			</section>
			{ownedPages.length > 0 || liveClaims.length > 0 ? (
				<section aria-labelledby="home-claims" className="flex flex-col gap-5">
					<h2 id="home-claims" className="type-title text-ink">
						{t("claimsHeading")}
					</h2>
					<DataTable aria-labelledby="home-claims">
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.page")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
							<DataTableHeaderCell>
								<span className="sr-only">{t("columns.next")}</span>
							</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{[...ownedPages, ...liveClaims].map((claim) => (
								<DataTableRow key={claim.id}>
									<DataTableCell>
										{labels.personName({
											...claim,
											lastName: formatPersonName(claim.lastName, { familyName: true }),
										})}
										<span className="block text-meta text-ink-muted tabular">
											{claim.nationalId}
										</span>
									</DataTableCell>
									<DataTableCell>
										<Badge tone={claim.status === "verified" ? "stamp" : "ink"}>
											{tClaim(`check.claim.${claim.status as "open" | "in_review" | "verified"}`)}
										</Badge>
									</DataTableCell>
									<DataTableCell align="end">
										{claim.status === "verified" ? (
											<Link
												href={
													claim.ownerOrgId && isStructure(claim.ownerOrgId)
														? {
																pathname: "/pro/structures/[id]",
																params: { id: claim.ownerOrgId },
															}
														: PRO_ROUTES.pageEditor
												}
												className="link"
											>
												{t("editPage")}
											</Link>
										) : (
											<Link
												href={{ pathname: "/pro/revendiquer/[id]", params: { id: claim.id } }}
												className="link"
											>
												{t("openClaim")}
											</Link>
										)}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				</section>
			) : null}
			{stats ? (
				<section aria-labelledby="home-page" className="flex max-w-[65ch] flex-col gap-3">
					<h2 id="home-page" className="type-title text-ink">
						{t("pageHeading")}
					</h2>
					<p className="text-body text-ink">
						{t("pageSummary", {
							views: stats.totals.viewsLast30Days,
							score: stats.completion.score,
						})}
					</p>
					<ul className="flex flex-wrap gap-x-6 gap-y-1">
						<li>
							<Link href={PRO_ROUTES.stats} className="link inline-flex min-h-11 items-center">
								{t("statsLink")}
							</Link>
						</li>
						<li>
							<Link href={PRO_ROUTES.share} className="link inline-flex min-h-11 items-center">
								{t("shareLink")}
							</Link>
						</li>
					</ul>
				</section>
			) : null}
			{invitations.length > 0 ? (
				<section aria-labelledby="home-invitations" className="flex max-w-[65ch] flex-col gap-3">
					<h2 id="home-invitations" className="type-title text-ink">
						{t("invitationsHeading")}
					</h2>
					<ul className="flex flex-col gap-2">
						{invitations.map((invitation) => (
							<li key={invitation.id} className="flex flex-col gap-1">
								<span className="text-body text-ink">
									{t("invitationBody", { practice: invitation.practiceName })}
								</span>
								<Link
									href={{ pathname: "/pro/invitation/[id]", params: { id: invitation.id } }}
									className="link"
								>
									{t("invitationLink")}
								</Link>
							</li>
						))}
					</ul>
				</section>
			) : null}
			{!editable && marketOf(locale) === "FR" && locumEnabled() ? (
				<section aria-labelledby="home-licence" className="flex max-w-[65ch] flex-col gap-3">
					<h2 id="home-licence" className="type-title text-ink">
						{t("licence.heading")}
					</h2>
					<p className="text-body text-ink">{t("licence.body")}</p>
					<p>
						<Link href={PRO_ROUTES.locumLicence} className="link">
							{t("licence.link")}
						</Link>
					</p>
				</section>
			) : null}
			{practice ? (
				<section aria-labelledby="home-agenda" className="flex max-w-[65ch] flex-col gap-3">
					<h2 id="home-agenda" className="type-title text-ink">
						{t("agendaHeading")}
					</h2>
					<p className="text-body text-ink">{t("agendaBody")}</p>
					<p>
						<Link href={PRO_ROUTES.today} className="link">
							{t("agendaLink")}
						</Link>
					</p>
				</section>
			) : null}
			<section aria-labelledby="home-security" className="flex max-w-[65ch] flex-col gap-3">
				<h2 id="home-security" className="type-title text-ink">
					{t("securityHeading")}
				</h2>
				<p className="text-body text-ink">{t("securityBody")}</p>
				<p>
					<Link href={PRO_ROUTES.security} className="link">
						{t("securityLink")}
					</Link>
				</p>
			</section>
		</ProShell>
	);
}

export default async function ProHomePage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Home locale={locale} />
		</Suspense>
	);
}
