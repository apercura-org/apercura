import { Badge } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

export type CheckStatus = "pending" | "passed" | "failed" | undefined;

/**
 * One way of proving the claim: its heading, the state of its check and what it asks, on the
 * left from 768 px, the action beside them. Whitespace alone sets it apart from the next.
 */
export function ClaimSection({
	id,
	title,
	status,
	lead,
	children,
}: {
	id: string;
	title: string;
	status?: ReactNode;
	lead?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="grid gap-6 md:grid-cols-12">
			<div className="flex flex-col gap-3 md:col-span-5">
				<h2 id={id} className="type-title text-ink">
					{title}
				</h2>
				{status ? <div className="flex">{status}</div> : null}
				{lead ? <div className="max-w-[60ch] text-body text-ink">{lead}</div> : null}
			</div>
			<div className="flex min-w-0 flex-col gap-5 md:col-span-7">{children}</div>
		</section>
	);
}

/** The state of one check, in words (passed in the accent: verified). */
export function CheckBadge({ status }: { status: CheckStatus }) {
	const t = useTranslations("Claim.check");
	if (status === "passed") return <Badge tone="stamp">{t("passed")}</Badge>;
	if (status === "failed") return <Badge tone="error">{t("failed")}</Badge>;
	if (status === "pending") return <Badge>{t("pending")}</Badge>;
	return <Badge>{t("notStarted")}</Badge>;
}

/** The error codes `Claim.errors` names; any other reads as "generic". */
export const errorKeys = new Set([
	"NOT_OPEN",
	"METHOD_UNAVAILABLE",
	"TOO_MANY_ATTEMPTS",
	"NOT_SUBMITTABLE",
	"BAD_DOCUMENT",
	"PSC_MISSING",
	"FROZEN",
]);
