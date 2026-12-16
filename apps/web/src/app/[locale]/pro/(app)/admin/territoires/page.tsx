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
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { AdminTerritoryForm } from "~/components/pro/territories/admin-territory-form";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { territoriesOffered } from "~/server/territories/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/territoires">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Territories" });
	return { title: t("admin.metaTitle"), robots: NO_INDEX };
}

async function Territories({ locale }: { locale: Locale }) {
	if (!territoriesOffered(locale)) notFound();
	await requirePlatformAdminPage(locale);
	const t = await getTranslations({ locale, namespace: "Territories.admin" });
	const format = await getFormatter({ locale });
	const territories = await caller.territories.adminList();
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminTerritories}
			current={PRO_ROUTES.adminTerritories}
			title={t("title")}
			lead={t("lead")}
		>
			<section aria-labelledby="admin-territories" className="flex flex-col gap-5">
				<h2 id="admin-territories" className="type-title text-ink">
					{t("listHeading")}
				</h2>
				{territories.length === 0 ? (
					<EmptyState title={t("emptyTitle")} description={t("emptyBody")} />
				) : (
					<DataTable aria-labelledby="admin-territories" stacked>
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.name")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.text")}</DataTableHeaderCell>
							<DataTableHeaderCell align="end">{t("columns.places")}</DataTableHeaderCell>
							<DataTableHeaderCell align="end">{t("columns.editors")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{territories.map((territory) => (
								<DataTableRow key={territory.id}>
									<DataTableCell>
										<Link
											href={{
												pathname: "/pro/admin/territoires/[id]",
												params: { id: territory.id },
											}}
											className="link font-semibold"
										>
											{territory.name}
										</Link>
									</DataTableCell>
									<DataTableCell label={t("columns.status")}>
										{t(`status.${territory.status}`)}
									</DataTableCell>
									<DataTableCell label={t("columns.text")}>
										{territory.draft === "submitted" ? (
											<Badge tone="stamp">{t("draftStatus.submitted")}</Badge>
										) : (
											t(`draftStatus.${territory.draft}`)
										)}
									</DataTableCell>
									<DataTableCell label={t("columns.places")} align="end" className="tabular">
										{format.number(territory.places)}
									</DataTableCell>
									<DataTableCell label={t("columns.editors")} align="end" className="tabular">
										{format.number(territory.editors)}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				)}
			</section>
			<section aria-labelledby="admin-territory-new" className="flex flex-col gap-5">
				<h2 id="admin-territory-new" className="type-title text-ink">
					{t("newHeading")}
				</h2>
				<AdminTerritoryForm />
			</section>
		</ProShell>
	);
}

export default async function AdminTerritoriesPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Territories locale={locale} />
		</Suspense>
	);
}
