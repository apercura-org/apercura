import { Button, Input, Label, Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { getPathname, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { parseFinessRef } from "~/lib/finess-ref";
import { getTaxonomyLabels } from "~/lib/labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { claimDocumentsEnabled } from "~/server/features";
import { caller } from "~/trpc/server";
import { ClaimStartButton } from "../claim-start";
import { PRO_MESSAGES } from "../pro-messages";
import { ProShell } from "../pro-shell";

const sectionHeading = "type-title text-ink";

/**
 * `/pro/revendiquer?finess=…`: the claim of a health centre or a maison de santé by its person in
 * charge (FEATURE_STRUCTURES). A document, then a call to the register's number or a code posted to
 * its address (FEATURE_CLAIM_BY_POST); a structure with neither is told so here, before anyone sends
 * a document for nothing.
 */
export async function StructureStart({ locale, value }: { locale: Locale; value: string }) {
	const finess = parseFinessRef(value);
	await requireProAccess(
		locale,
		["ready"],
		finess ? { pathname: "/pro/revendiquer", query: { finess } } : null,
	);
	const t = await getTranslations({ locale, namespace: "Claim" });
	const tStructures = await getTranslations({ locale, namespace: "Structures.claim" });
	const labels = await getTaxonomyLabels(locale);
	const structure = finess ? await caller.structures.preview({ finess }).catch(() => null) : null;
	const claimed = structure?.claimStatus === "claimed";
	const kind = structure ? labels.occupation(structure.listingSlug, "other") : null;

	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.claimStart}
			current={PRO_ROUTES.claimStart}
			title={t("structure.title")}
			lead={t("structure.lead")}
		>
			{structure ? (
				<section aria-labelledby="claim-record" className="flex flex-col gap-6">
					<h2 id="claim-record" className={sectionHeading}>
						{structure.name}
					</h2>
					<p className="text-body text-ink">
						{kind ? `${kind} · ` : null}
						{t("identifiers.FR-FINESS")} <span className="tabular">{structure.finess}</span>
						<br />
						<Link
							href={{ pathname: "/etablissement/[slug]", params: { slug: structure.slug } }}
							className="link inline-flex min-h-11 items-center"
						>
							{t("start.viewPage")}
						</Link>
					</p>
					{claimed ? (
						<Notice tone="info" title={t("start.contestTitle")} role="none">
							{t("structure.contestBody")}
						</Notice>
					) : null}
					{structure.claimable && claimDocumentsEnabled() ? (
						<ClaimStartButton finess={structure.finess} />
					) : (
						<Notice tone="info" title={t("structure.unavailableTitle")} role="none">
							{t(structure.claimable ? "structure.noDocuments" : "structure.noPhone")}
						</Notice>
					)}
				</section>
			) : (
				<section aria-labelledby="claim-find" className="flex max-w-2xl flex-col gap-5">
					<h2 id="claim-find" className={sectionHeading}>
						{tStructures("heading")}
					</h2>
					<Notice
						tone="error"
						title={t(finess ? "structure.notFound" : "structure.invalidFiness")}
					/>
					<form
						method="get"
						action={getPathname({ href: PRO_ROUTES.claimStart, locale })}
						className="flex flex-col gap-4"
					>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="claim-finess">{tStructures("finess")}</Label>
							<Input
								id="claim-finess"
								name="finess"
								autoComplete="off"
								maxLength={300}
								required
								defaultValue={value}
								aria-describedby="claim-finess-hint"
								className="tabular w-full max-w-sm"
							/>
							<p id="claim-finess-hint" className="text-meta text-ink-muted">
								{tStructures("finessHint")}
							</p>
						</div>
						<div>
							<Button intent="stamp" type="submit">
								{tStructures("submit")}
							</Button>
						</div>
					</form>
				</section>
			)}

			<section aria-labelledby="claim-how" className="flex max-w-[65ch] flex-col gap-4">
				<h2 id="claim-how" className={sectionHeading}>
					{t("structure.howHeading")}
				</h2>
				<div className="flex flex-col gap-1">
					<p className="type-subtitle text-ink">{t("methods.document.title")}</p>
					<p className="text-body text-ink">{t("structure.documentSummary")}</p>
				</div>
				{structure?.byPost ? (
					<div className="flex flex-col gap-1">
						<p className="type-subtitle text-ink">{t("methods.letter.title")}</p>
						<p className="text-body text-ink">{t("structure.letterSummary")}</p>
					</div>
				) : null}
				<p className="text-meta text-ink-muted">{t("start.factorNote")}</p>
			</section>
		</ProShell>
	);
}
