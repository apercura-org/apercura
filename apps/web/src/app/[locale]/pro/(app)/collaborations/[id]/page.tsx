import type { OpeningKind } from "@apercura/core/openings";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { OpeningRules } from "~/components/pro/openings/opening-rules";
import { PracticeOpening } from "~/components/pro/openings/practice-opening";
import { ReaderOpening } from "~/components/pro/openings/reader-opening";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { type LocumLabels, locumLabels } from "~/lib/locum-labels";
import { openingText } from "~/lib/opening-text";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { messagingEnabled } from "~/server/messaging/config";
import { openingsEnabled } from "~/server/openings/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/collaborations/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Openings.opening" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** What is looked for, for whom and where: the same words as in the lists. */
async function openingTitle(
	locale: Locale,
	labels: LocumLabels,
	{ kind, listingSlug }: { kind: OpeningKind; listingSlug: string },
	town: string | null,
) {
	const t = await getTranslations({ locale, namespace: "Openings.common" });
	const text = openingText(t, await getFormatter({ locale }), labels);
	return text.title({ kind, listingSlug, town });
}

async function Opening({
	locale,
	id,
	searchParams,
}: {
	locale: Locale;
	id: string;
	searchParams: Props["searchParams"];
}) {
	if (!openingsEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const t = await getTranslations({ locale, namespace: "Openings.opening" });
	const labels = await locumLabels(locale);
	const shell = { locale, messages: PRO_MESSAGES.openings, current: PRO_ROUTES.openings };

	// The practice's own opening first: nobody answers their own practice.
	for (const { organizationId, role } of (await getProContext(access.session.user.id)).practices) {
		const opening = await caller.openings.ofPractice
			.get({ organizationId, openingId: id })
			.catch(() => null);
		if (!opening) continue;
		const form = await caller.openings.ofPractice.form({ organizationId }).catch(() => null);
		return (
			<ProShell
				{...shell}
				title={await openingTitle(locale, labels, opening, opening.site?.town ?? null)}
				lead={t("practiceLead")}
			>
				<PracticeOpening
					organizationId={organizationId}
					initial={opening}
					form={form}
					labels={labels}
					canEngage={role !== "assistant"}
					notPublished={(await searchParams).brouillon === "1"}
					messaging={messagingEnabled()}
				>
					<OpeningRules
						locale={locale}
						professionCode={opening.professionCode}
						kind={opening.kind}
					/>
				</PracticeOpening>
			</ProShell>
		);
	}

	const found = await caller.openings.get({ openingId: id }).catch(() => null);
	if (!found) notFound();
	return (
		<ProShell
			{...shell}
			title={await openingTitle(locale, labels, found, found.town)}
			lead={t("readerLead")}
		>
			<ReaderOpening initial={found} labels={labels} messaging={messagingEnabled()}>
				<OpeningRules locale={locale} professionCode={found.professionCode} kind={found.kind} />
			</ReaderOpening>
		</ProShell>
	);
}

export default async function OpeningPage({ params, searchParams }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Opening locale={locale} id={id} searchParams={searchParams} />
		</Suspense>
	);
}
