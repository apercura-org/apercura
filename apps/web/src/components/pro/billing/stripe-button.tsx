"use client";

import { Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { SaveStatus } from "../save-status";

const KNOWN_FAILURES = new Set(["ALREADY_SUBSCRIBED", "NOT_IN_FRANCE", "TOO_MANY_REQUESTS"]);
const failureKey = (code: string) =>
	`errors.${KNOWN_FAILURES.has(code) ? code : "UNKNOWN"}` as "errors.UNKNOWN";

/**
 * Leaves for one of Stripe's pages: the checkout of a plan, or the portal without one. A full
 * navigation, not a form: the site's `form-action` policy stays its own address.
 */
export function StripeButton({
	organizationId,
	planKey,
	label,
	describedBy,
}: {
	organizationId: string;
	planKey?: string;
	label: string;
	/** Id of what the label alone does not say: the plan's name. */
	describedBy?: string;
}) {
	const t = useTranslations("Billing.leave");
	const locale = useLocale();
	const trpc = useTRPC();
	const [isLeaving, setLeaving] = useState(false);
	const leave = {
		onSuccess: ({ url }: { url: string }) => {
			setLeaving(true);
			window.location.assign(url);
		},
	};
	const checkout = useMutation(trpc.billing.checkout.mutationOptions(leave));
	const portal = useMutation(trpc.billing.portal.mutationOptions(leave));
	const { isPending, error } = planKey === undefined ? portal : checkout;

	useEffect(() => {
		// "Back" from Stripe's page shows this one as it was left, its button still waiting.
		const onShow = (event: PageTransitionEvent) => {
			if (event.persisted) setLeaving(false);
		};
		window.addEventListener("pageshow", onShow);
		return () => window.removeEventListener("pageshow", onShow);
	}, []);

	const onPress = () => {
		if (planKey === undefined) portal.mutate({ organizationId, locale });
		else checkout.mutate({ organizationId, planKey, locale });
	};
	return (
		<div className="flex flex-col items-start gap-3">
			<Button
				intent={planKey === undefined ? "ink" : "stamp"}
				onPress={onPress}
				isPending={isPending || isLeaving}
				pendingLabel={t("pending")}
				aria-describedby={describedBy}
			>
				{label}
			</Button>
			<SaveStatus result={error ? { tone: "error", text: t(failureKey(error.message)) } : null} />
		</div>
	);
}
