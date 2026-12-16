"use client";

import { Button, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";

const ERRORS = ["ALREADY_OWNER", "FROZEN", "NOT_FOUND", "INVALID_RPPS"] as const;

/**
 * "This is me", or "I am in charge of this establishment": opens the claim (or reopens the
 * caller's live one) and goes to it.
 */
export function ClaimStartButton(target: { reference: string } | { finess: string }) {
	const t = useTranslations("Claim");
	const router = useRouter();
	const trpc = useTRPC();
	const onSuccess = ({ id }: { id: string }) =>
		router.push({ pathname: "/pro/revendiquer/[id]", params: { id } });
	const page = useMutation(trpc.claims.start.mutationOptions({ onSuccess }));
	const establishment = useMutation(trpc.structures.startClaim.mutationOptions({ onSuccess }));
	const isStructure = "finess" in target;
	const start = isStructure ? establishment : page;
	const code = start.error?.data?.code === "TOO_MANY_REQUESTS" ? "TOO_MANY" : start.error?.message;
	const known = (ERRORS as readonly string[]).includes(code ?? "") ? code : null;
	return (
		<div className="flex flex-col gap-4">
			{start.error ? (
				<Notice
					tone="error"
					title={
						code === "TOO_MANY"
							? t("errors.TOO_MANY")
							: known
								? t(`errors.${known as (typeof ERRORS)[number]}`)
								: t("errors.generic")
					}
				>
					{code === "ALREADY_OWNER" ? (
						<Link
							href={isStructure ? PRO_ROUTES.structures : PRO_ROUTES.pageEditor}
							className="link"
						>
							{t("start.goToPage")}
						</Link>
					) : null}
				</Notice>
			) : null}
			<div>
				<Button
					intent="stamp"
					size="lg"
					isPending={start.isPending || start.isSuccess}
					pendingLabel={t("pending")}
					onPress={() =>
						"finess" in target
							? establishment.mutate({ finess: target.finess })
							: page.mutate({ ref: target.reference })
					}
				>
					{t(isStructure ? "structure.confirm" : "start.confirm")}
				</Button>
			</div>
		</div>
	);
}
