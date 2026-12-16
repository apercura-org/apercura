import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { BillingForm } from "~/components/pro/locum/billing-form";
import { StatementSidesNav } from "~/components/pro/locum/statement-sides-nav";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { statementSides } from "~/server/locum/statement-sides";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/facturation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.statements.billingPage" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Billing({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.statements.billingPage" });
	const found = await statementSides(access.session.user.id, (await searchParams).cote);
	const sides = found.sides.filter(({ canEngage }) => canEngage);
	const current = sides.find(({ side }) => side === found.current?.side) ?? sides[0];
	const details = !current
		? null
		: current.organizationId === null
			? await caller.locum.statements.mine.billing()
			: await caller.locum.statements.practice.billing({ organizationId: current.organizationId });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={current ? t("lead") : undefined}
		>
			{current ? (
				<>
					<StatementSidesNav
						locale={locale}
						pathname={PRO_ROUTES.locumBilling}
						sides={sides.map(({ side }) => side)}
						current={current.side}
					/>
					<BillingForm
						key={current.side}
						initial={details}
						organizationId={current.organizationId}
					/>
					<p>
						<Link
							href={{
								pathname: PRO_ROUTES.locumStatements,
								query: { cote: current.side === "locum" ? "remplacant" : "cabinet" },
							}}
							className={`link ${standaloneLink}`}
						>
							{t("back")}
						</Link>
					</p>
				</>
			) : (
				<EmptyState
					title={t("empty.title")}
					description={t("empty.body")}
					action={
						<Link href={PRO_ROUTES.locum} className={buttonClass("ink")}>
							{t("empty.action")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function BillingPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Billing locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
