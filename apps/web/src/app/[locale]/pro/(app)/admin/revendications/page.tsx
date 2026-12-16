import { formatPersonName } from "@apercura/core";
import {
	Badge,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
} from "@apercura/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { displayId } from "~/lib/practitioner-key";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/revendications">;

const METHODS = ["psc", "registry_email", "letter", "document", "phone_callback"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	return { title: t("claims.metaTitle"), robots: NO_INDEX };
}

async function Queue({ locale }: { locale: Locale }) {
	await requirePlatformAdminPage(locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	const tClaim = await getTranslations({ locale, namespace: "Claim" });
	const format = await getFormatter({ locale });
	const labels = await getTaxonomyLabels(locale);
	const queue = await caller.admin.claims.queue();
	const rows = queue.map((claim) => ({
		id: claim.id,
		href: { pathname: "/pro/admin/revendications/[id]", params: { id: claim.id } } as const,
		name: labels.personName({
			...claim,
			lastName: formatPersonName(claim.lastName, { familyName: true }),
		}),
		// An RPPS in France; the list and its key elsewhere (`Vienna list w7983`).
		rpps:
			claim.idScheme === "RPPS"
				? claim.nationalId
				: `${tClaim(`identifiers.${claim.idScheme as "AT-WIEN"}`)} ${displayId(claim)}`,
		email: claim.email,
		contest: claim.contest,
		proofs: METHODS.filter((method) => claim.methods?.[method]).map((method) =>
			t("claims.proofLine", {
				method: tClaim(`methods.${method}.short`),
				status: tClaim(`check.${claim.methods?.[method] as "pending" | "passed" | "failed"}`),
			}),
		),
		submitted: claim.submittedAt
			? format.dateTime(new Date(claim.submittedAt), { dateStyle: "medium", timeStyle: "short" })
			: null,
	}));
	return (
		<ProShell
			locale={locale}
			current={PRO_ROUTES.adminClaims}
			title={t("claims.title")}
			lead={t("claims.lead")}
		>
			<section aria-labelledby="admin-queue" className="flex flex-col gap-5">
				<h2 id="admin-queue" className="type-title text-ink">
					{queue.length > 0
						? t("claims.queueHeading", { count: queue.length })
						: t("claims.queueEmpty")}
				</h2>
				{queue.length === 0 ? (
					<EmptyState title={t("claims.emptyTitle")} description={t("claims.emptyBody")} />
				) : (
					<DataTable aria-labelledby="admin-queue" stacked>
						<DataTableHeader>
							<DataTableHeaderCell>{t("claims.columns.practitioner")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("claims.columns.claimant")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("claims.columns.proofs")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("claims.columns.submitted")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{rows.map((row) => (
								<DataTableRow key={row.id}>
									<DataTableCell>
										<Link href={row.href} className="link font-semibold">
											{row.name}
										</Link>
										<span className="block text-meta text-ink-muted tabular">{row.rpps}</span>
										{row.contest ? (
											<span className="mt-1 block">
												<Badge tone="error">{t("claims.contest")}</Badge>
											</span>
										) : null}
									</DataTableCell>
									<DataTableCell label={t("claims.columns.claimant")} className="text-meta">
										<BreakableEmail email={row.email} />
									</DataTableCell>
									<DataTableCell label={t("claims.columns.proofs")}>
										<ul className="flex flex-col gap-1 text-meta">
											{row.proofs.map((proof) => (
												<li key={proof}>{proof}</li>
											))}
										</ul>
									</DataTableCell>
									<DataTableCell
										label={t("claims.columns.submitted")}
										className="tabular text-meta"
									>
										{row.submitted ?? "—"}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				)}
			</section>
		</ProShell>
	);
}

export default async function AdminClaimsPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Queue locale={locale} />
		</Suspense>
	);
}

/** An email address that wraps only after its "@" and its dots, never inside a word. */
function BreakableEmail({ email }: { email: string }) {
	const parts = email.split(/(?<=[@.])/);
	return (
		<span>
			{parts.map((part, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: fixed split of one string
				<span key={index}>
					{part}
					{index < parts.length - 1 ? <wbr /> : null}
				</span>
			))}
		</span>
	);
}
