import { Button, Input, Label } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { PractitionerAgendas } from "~/components/pro/structures/practitioner-agendas";
import { StructureAnswers } from "~/components/pro/structures/structure-answers";
import { getPathname, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";
import { structureAgendasEnabled } from "~/server/structures/agendas/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures">;

const heading = "type-title text-ink";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Structures" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/**
 * The two sides of a structure's page: for the person in charge, those they manage and how to
 * claim one; for a practitioner, those that ask to show them or do.
 */
async function Structures({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Structures" });
	const { structures, practices } = await getProContext(access.session.user.id);
	const practice = practices.find((page) => page.isOwner && page.country === "FR");
	const invited = practice
		? await caller.structures.ofPractice({ organizationId: practice.organizationId })
		: [];
	const tAgendas = await getTranslations({ locale, namespace: "StructureAgendas" });
	const agendas =
		practice && structureAgendasEnabled()
			? await caller.structureAgendas.ofPractice({ organizationId: practice.organizationId })
			: null;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.structureAgendas}
			current={PRO_ROUTES.structures}
			title={t("title")}
			lead={t("lead")}
		>
			{structures.length > 0 ? (
				<section aria-labelledby="structures-mine" className="flex flex-col gap-4">
					<h2 id="structures-mine" className={heading}>
						{t("mine")}
					</h2>
					<ul className="flex flex-col gap-1">
						{structures.map((structure) => (
							<li key={structure.organizationId}>
								<Link
									href={{
										// A secretary has no other page there than the agendas.
										pathname: structure.canEdit
											? "/pro/structures/[id]"
											: "/pro/structures/[id]/agenda",
										params: { id: structure.organizationId },
									}}
									className="link inline-flex min-h-11 items-center text-body"
								>
									{structure.name}
								</Link>
							</li>
						))}
					</ul>
				</section>
			) : null}
			{practice ? (
				<section aria-labelledby="structures-invited" className="flex flex-col gap-4">
					<h2 id="structures-invited" className={heading}>
						{t("answers.heading")}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">{t("answers.lead")}</p>
					<StructureAnswers organizationId={practice.organizationId} structures={invited} />
				</section>
			) : null}
			{practice && agendas ? (
				<section aria-labelledby="structures-agendas" className="flex flex-col gap-4">
					<h2 id="structures-agendas" className={heading}>
						{tAgendas("practitioner.heading")}
					</h2>
					<p className="max-w-[65ch] text-body text-ink">{tAgendas("practitioner.lead")}</p>
					<PractitionerAgendas organizationId={practice.organizationId} agendas={agendas} />
				</section>
			) : null}
			<section aria-labelledby="structures-claim" className="flex max-w-2xl flex-col gap-4">
				<h2 id="structures-claim" className={heading}>
					{t("claim.heading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t("claim.lead")}</p>
				<form
					method="get"
					action={getPathname({ href: PRO_ROUTES.claimStart, locale })}
					className="flex flex-col gap-4"
				>
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="structure-finess">{t("claim.finess")}</Label>
						<Input
							id="structure-finess"
							name="finess"
							autoComplete="off"
							maxLength={300}
							required
							aria-describedby="structure-finess-hint"
							className="tabular w-full max-w-sm"
						/>
						<p id="structure-finess-hint" className="text-meta text-ink-muted">
							{t("claim.finessHint")}
						</p>
					</div>
					<div>
						<Button intent="ink" type="submit">
							{t("claim.submit")}
						</Button>
					</div>
				</form>
			</section>
		</ProShell>
	);
}

export default async function StructuresPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Structures locale={locale} />
		</Suspense>
	);
}
