import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { ContractNotice, DentistContract } from "~/components/locum-contract/notices";
import { ContractView } from "~/components/pro/locum/contract-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { secondFactors } from "~/server/auth/membership";
import { getDb } from "~/server/db";
import { contractsEnabled } from "~/server/locum/config";
import type { EngagementContracts } from "~/server/locum/contract-view";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/engagements/[id]/contrat">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "LocumContract.pro" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The contracts of one side; null for a profession without one, undefined without access. */
async function contractsFor(
	read: () => Promise<EngagementContracts>,
): Promise<EngagementContracts | null | undefined> {
	try {
		return await read();
	} catch (error) {
		return error instanceof Error && error.message === "WRONG_PROFESSION" ? null : undefined;
	}
}

/** On the side the person is on: as the locum, or for a practice of theirs. */
async function sideOf(userId: string, engagementId: string) {
	const { mine, practice } = caller.locum.contracts;
	const own = await contractsFor(() => mine.ofEngagement({ engagementId }));
	if (own !== undefined) return { contracts: own, organizationId: null, canEngage: true };
	for (const { organizationId, role } of (await getProContext(userId)).practices) {
		const contracts = await contractsFor(() =>
			practice.ofEngagement({ organizationId, engagementId }),
		);
		if (contracts !== undefined) {
			return { contracts, organizationId, canEngage: role !== "assistant" };
		}
	}
	return null;
}

async function Contract({ locale, id }: { locale: Locale; id: string }) {
	if (!contractsEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const userId = access.session.user.id;
	const found = await sideOf(userId, id);
	if (!found) notFound();
	const t = await getTranslations({ locale, namespace: "LocumContract.pro" });
	const { contracts, organizationId, canEngage } = found;
	const { totp, passkeys } = await secondFactors(getDb(), userId);
	const other = contracts?.facts[contracts.side === "practice" ? "locum" : "replaced"].name;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locumContract}
			current={PRO_ROUTES.locum}
			title={other ? t("title", { name: other }) : t("dentistTitle")}
			lead={contracts ? t("lead") : undefined}
		>
			<div className="flex flex-col gap-10">
				<p>
					<Link
						href={{ pathname: "/pro/remplacements/engagements/[id]", params: { id } }}
						className={`link ${standaloneLink} text-body`}
					>
						{t("back")}
					</Link>
				</p>
				{contracts ? (
					<>
						<ContractNotice locale={locale} />
						<ContractView
							initial={contracts}
							organizationId={organizationId}
							canEngage={canEngage}
							factors={{ totp, passkeys: passkeys > 0 }}
						/>
					</>
				) : (
					<DentistContract locale={locale} />
				)}
			</div>
		</ProShell>
	);
}

export default async function ContractPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Contract locale={locale} id={id} />
		</Suspense>
	);
}
