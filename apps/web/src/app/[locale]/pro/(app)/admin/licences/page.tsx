import {
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
} from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { locumEnabled } from "~/server/locum/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/licences">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	return { title: t("licences.metaTitle"), robots: NO_INDEX };
}

async function Queue({ locale }: { locale: Locale }) {
	if (!locumEnabled()) notFound();
	await requirePlatformAdminPage(locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	const format = await getFormatter({ locale });
	const labels = await locumLabels(locale);
	const { pending, approved } = await caller.admin.licences.queue();
	const day = (iso: string) => {
		const date = parseIsoDate(iso);
		return date ? format.dateTime(noonOf(date), { timeZone: "UTC", dateStyle: "medium" }) : iso;
	};
	const table = (heading: string, rows: typeof pending) => (
		<DataTable aria-labelledby={heading} stacked>
			<DataTableHeader>
				<DataTableHeaderCell>{t("licences.columns.person")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("licences.columns.council")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("licences.columns.expiresOn")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("licences.columns.sent")}</DataTableHeaderCell>
			</DataTableHeader>
			<DataTableBody>
				{rows.map((row) => (
					<DataTableRow key={row.id}>
						<DataTableCell>
							<Link
								href={{ pathname: "/pro/admin/licences/[id]", params: { id: row.id } }}
								className="link font-semibold"
							>
								{row.firstName} {row.lastName}
							</Link>
							<span className="block text-meta text-ink-muted">
								{labels[row.listingSlug] ?? row.listingSlug}
							</span>
							<span className="block break-all text-meta text-ink-muted">{row.email}</span>
						</DataTableCell>
						<DataTableCell label={t("licences.columns.council")}>{row.council}</DataTableCell>
						<DataTableCell label={t("licences.columns.expiresOn")} className="tabular text-meta">
							{day(row.expiresOn)}
						</DataTableCell>
						<DataTableCell label={t("licences.columns.sent")} className="tabular text-meta">
							{format.dateTime(row.createdAt, { dateStyle: "medium", timeStyle: "short" })}
						</DataTableCell>
					</DataTableRow>
				))}
			</DataTableBody>
		</DataTable>
	);
	return (
		<ProShell
			locale={locale}
			current={PRO_ROUTES.adminLicences}
			title={t("licences.title")}
			lead={t("licences.lead")}
		>
			<section aria-labelledby="admin-licences" className="flex flex-col gap-5">
				<h2 id="admin-licences" className="type-title text-ink">
					{t("licences.pendingHeading", { count: pending.length })}
				</h2>
				{pending.length === 0 ? (
					<EmptyState title={t("licences.emptyTitle")} description={t("licences.emptyBody")} />
				) : (
					table("admin-licences", pending)
				)}
			</section>
			{approved.length > 0 ? (
				<section aria-labelledby="admin-licences-approved" className="flex flex-col gap-5">
					<h2 id="admin-licences-approved" className="type-title text-ink">
						{t("licences.approvedHeading", { count: approved.length })}
					</h2>
					{table("admin-licences-approved", approved)}
				</section>
			) : null}
		</ProShell>
	);
}

export default async function AdminLicencesPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Queue locale={locale} />
		</Suspense>
	);
}
