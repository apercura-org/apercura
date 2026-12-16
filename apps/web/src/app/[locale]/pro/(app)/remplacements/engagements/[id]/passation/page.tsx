import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { LocumHandover } from "~/components/pro/locum/handover/locum-handover";
import { PracticeHandover } from "~/components/pro/locum/handover/practice-handover";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { locumEnabled } from "~/server/locum/config";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/engagements/[id]/passation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "LocumHandover.page" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** The handover on the side the person is on: as the locum, or for a practice of theirs. */
async function handoverOf(userId: string, engagementId: string) {
	const mine = await caller.locumHandover.get({ engagementId }).catch(() => null);
	if (mine) return { name: mine.replacedName, title: "locumTitle", mine } as const;
	for (const practice of (await getProContext(userId)).practices) {
		const ours = await caller.locumHandover
			.getForPractice({ organizationId: practice.organizationId, engagementId })
			.catch(() => null);
		if (ours) return { name: ours.locumName, title: "practiceTitle", ours, practice } as const;
	}
	return null;
}

async function Handover({ locale, id }: { locale: Locale; id: string }) {
	if (!locumEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	if (!z.uuid().safeParse(id).success) notFound();
	const found = await handoverOf(access.session.user.id, id);
	if (!found) notFound();
	const t = await getTranslations({ locale, namespace: "LocumHandover.page" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locumHandover}
			current={PRO_ROUTES.locum}
			title={t(found.title, { name: found.name })}
			lead={t(found.mine ? "locumLead" : "practiceLead")}
		>
			<div className="flex flex-col gap-12">
				<p>
					<Link
						href={{ pathname: "/pro/remplacements/engagements/[id]", params: { id } }}
						className="link inline-flex min-h-11 items-center"
					>
						{t("back")}
					</Link>
				</p>
				{found.mine ? (
					<LocumHandover initial={found.mine} />
				) : (
					<PracticeHandover
						initial={found.ours}
						organizationId={found.practice.organizationId}
						canEngage={found.practice.role !== "assistant"}
					/>
				)}
			</div>
		</ProShell>
	);
}

export default async function HandoverPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Handover locale={locale} id={id} />
		</Suspense>
	);
}
