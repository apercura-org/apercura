import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { StatementSidesNav } from "~/components/pro/locum/statement-sides-nav";
import { StatementYear } from "~/components/pro/locum/statement-year";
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
import { statementSides } from "~/server/locum/statement-sides";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/releves">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.statements.yearPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Statements({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.statements.yearPage" });
	const { cote, annee } = await searchParams;
	const { sides, current } = await statementSides(access.session.user.id, cote);
	// Anything but a year of this century reads as this year.
	const year = typeof annee === "string" && /^20\d{2}$/.test(annee) ? Number(annee) : null;
	const data = !current
		? null
		: current.organizationId === null
			? await caller.locum.statements.mine.year({ year })
			: await caller.locum.statements.practice.year({
					organizationId: current.organizationId,
					year,
				});
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={t("lead")}
		>
			{current && data ? (
				<>
					<StatementSidesNav
						locale={locale}
						pathname={PRO_ROUTES.locumStatements}
						sides={sides.map(({ side }) => side)}
						current={current.side}
					/>
					<StatementYear
						data={data}
						side={current.side}
						organizationId={current.organizationId}
						labels={await locumLabels(locale)}
					/>
					<div className="flex flex-col">
						{current.canEngage ? (
							<Link
								href={{
									pathname: PRO_ROUTES.locumBilling,
									query: { cote: current.side === "locum" ? "remplacant" : "cabinet" },
								}}
								className={`link ${standaloneLink}`}
							>
								{t("billing")}
							</Link>
						) : null}
						<Link href={PRO_ROUTES.locum} className={`link ${standaloneLink}`}>
							{t("back")}
						</Link>
					</div>
				</>
			) : (
				<EmptyState
					title={t("empty.title")}
					description={t("empty.body")}
					action={
						<Link href={PRO_ROUTES.locum} className={buttonClass("ink")}>
							{t("back")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function StatementsPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Statements locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
