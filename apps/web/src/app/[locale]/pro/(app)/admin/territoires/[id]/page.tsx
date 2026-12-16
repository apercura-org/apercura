import { Notice } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import {
	TerritoryEditors,
	TerritoryPublication,
	TerritoryReview,
} from "~/components/pro/territories/admin-territory-actions";
import { AdminTerritoryForm } from "~/components/pro/territories/admin-territory-form";
import { TerritoryPresentation } from "~/components/territories/territory-presentation";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { territoriesOffered } from "~/server/territories/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/territoires/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Territories" });
	return { title: t("admin.metaTitle"), robots: NO_INDEX };
}

async function Detail({ locale, id }: { locale: Locale; id: string }) {
	if (!territoriesOffered(locale)) notFound();
	await requirePlatformAdminPage(locale);
	if (!z.uuid().safeParse(id).success) notFound();
	const territory = await caller.territories.adminGet({ territoryId: id }).catch(() => null);
	if (!territory) notFound();
	const t = await getTranslations({ locale, namespace: "Territories.admin" });
	const { name, slug, status, presented, draft, places, editors } = territory;
	const waiting = draft.status === "submitted";
	/** Why the page cannot go online yet. */
	const noPlace = status !== "published" && places.length === 0;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminTerritories}
			current={PRO_ROUTES.adminTerritories}
			title={name}
		>
			<p>
				<Link href={PRO_ROUTES.adminTerritories} className="link inline-flex min-h-11 items-center">
					{t("back")}
				</Link>
			</p>

			{/* Before everything else: somebody may be waiting for this answer. */}
			<section aria-labelledby="territory-review" className="flex flex-col gap-5">
				<h2 id="territory-review" className="type-title text-ink">
					{waiting ? t("reviewHeading") : t("columns.text")}
				</h2>
				{waiting ? (
					<>
						<p className="max-w-[65ch] text-body text-ink">{t("reviewLead")}</p>
						<TerritoryPresentation
							locale={locale}
							name={name}
							introduction={draft.introduction}
							logoUrl={draft.logoUrl}
							website={draft.website}
							contactName={draft.contactName}
							contactEmail={draft.contactEmail}
							contactPhone={draft.contactPhone}
						/>
						{draft.website ? (
							<p className="break-all text-meta text-ink-muted">
								{t("siteAddress", { url: draft.website })}
							</p>
						) : null}
					</>
				) : (
					<p className="text-body text-ink">
						{t("textState", { state: t(`draftStatus.${draft.status}`) })}
					</p>
				)}
				<TerritoryReview territoryId={id} revision={draft.revision} waiting={waiting} />
			</section>

			<section aria-labelledby="territory-online" className="flex flex-col gap-4">
				<h2 id="territory-online" className="type-title text-ink">
					{t("onlineHeading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t(`statusLong.${status}`)}</p>
				{status === "published" ? (
					<p>
						<Link
							href={{ pathname: TERRITORY_PAGE_PATH, params: { slug } }}
							className="link inline-flex min-h-11 items-center"
						>
							{t("seePage")}
						</Link>
					</p>
				) : null}
				{presented ? null : <Notice tone="info" title={t("noText")} />}
				{noPlace ? (
					<Notice tone="info" title={t("noPlace")} />
				) : (
					<TerritoryPublication territoryId={id} status={status} />
				)}
			</section>

			<section aria-labelledby="territory-setup" className="flex flex-col gap-5">
				<h2 id="territory-setup" className="type-title text-ink">
					{t("setupHeading")}
				</h2>
				<AdminTerritoryForm
					territory={{
						id,
						name,
						slug,
						slugLocked: territory.slugLocked,
						places: places.map(({ code }) => code).join(" "),
					}}
				/>
				{places.length > 0 ? (
					<p className="max-w-[65ch] text-meta text-ink-muted">
						{places.map((place) => `${place.name} (${place.code})`).join(", ")}
					</p>
				) : null}
			</section>

			<section aria-labelledby="territory-editors" className="flex flex-col gap-5">
				<h2 id="territory-editors" className="type-title text-ink">
					{t("editorsHeading")}
				</h2>
				<TerritoryEditors territoryId={id} editors={editors} />
			</section>
		</ProShell>
	);
}

export default async function AdminTerritoryPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Detail locale={locale} id={id} />
		</Suspense>
	);
}
