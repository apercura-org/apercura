"use client";

import { countryAdapter } from "@apercura/core/country";
import { Badge, buttonClass, CheckIcon, Notice, Seal } from "@apercura/ui";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import type { AppRouter } from "~/trpc/routers/_app";

type ClaimData = inferRouterOutputs<AppRouter>["claims"]["get"];

/** Where the claim stands: verified (with the seal and the next step), in review, refused, closed. */
export function ClaimStatus({ data }: { data: ClaimData }) {
	const t = useTranslations("Claim");
	const format = useFormatter();
	const { claim } = data;
	if (claim.status === "verified") {
		// The stamp law: verified is printed in teal, with the page's seal ringed in stamp ink.
		return (
			<section
				aria-labelledby="claim-verified"
				role="status"
				className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6"
			>
				<Seal rpps={data.practitioner.nationalId} verified size={72} />
				<div className="flex min-w-0 flex-col gap-3">
					<div>
						<Badge tone="stamp">
							<CheckIcon className="size-4" strokeWidth={2.5} />
							{t("status.verifiedBadge")}
						</Badge>
					</div>
					<h2 id="claim-verified" className="type-title text-ink">
						{t("status.verified")}
					</h2>
					{/* Only where the practitioner's market has booking (none in Austria). */}
					{countryAdapter(data.practitioner.country).features.booking &&
					claim.bookingOpensAt &&
					new Date(claim.bookingOpensAt) > new Date() ? (
						<p className="max-w-[60ch] text-body text-ink">
							{t("status.bookingDelay", {
								date: format.dateTime(new Date(claim.bookingOpensAt), { dateStyle: "long" }),
							})}
						</p>
					) : null}
					<div>
						<Link
							href={data.isStructure ? PRO_ROUTES.structures : PRO_ROUTES.onboarding}
							className={buttonClass("stamp")}
						>
							{t(data.isStructure ? "structure.continue" : "status.continue")}
						</Link>
					</div>
				</div>
			</section>
		);
	}
	if (claim.status === "in_review") {
		return (
			<Notice tone="info" title={t("status.in_review")} role="status">
				{data.isStructure
					? t(
							data.checks.letter === "passed"
								? "structure.reviewLeadByPost"
								: claim.contest
									? "structure.contestReview"
									: "structure.reviewBody",
						)
					: t(claim.contest ? "status.contestReview" : "status.reviewBody")}
			</Notice>
		);
	}
	if (claim.status === "rejected") {
		return (
			<Notice tone="error" title={t("status.rejected")}>
				{claim.decisionReason ? t("status.reason", { reason: claim.decisionReason }) : null}
			</Notice>
		);
	}
	if (claim.status === "withdrawn" || claim.status === "superseded") {
		return <Notice tone="info" title={t(`status.${claim.status}`)} />;
	}
	return claim.contest ? (
		<Notice tone="info" title={t("status.contestTitle")} role="none">
			{t(data.isStructure ? "structure.contestReview" : "status.contestBody")}
		</Notice>
	) : null;
}
