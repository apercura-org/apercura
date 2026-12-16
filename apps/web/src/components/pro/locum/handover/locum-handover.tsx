"use client";

import { Badge, Notice, Switch } from "@apercura/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageSection } from "~/components/page-frame";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../../agenda/agenda-shared";
import type { Result } from "../locum-shared";
import {
	accessState,
	type LocumHandover as Handover,
	useHandoverError,
	useHandoverRefresh,
} from "./handover-shared";
import { PublishedDays } from "./public-page";
import { SheetRead } from "./sheet-read";
import { useWindowText } from "./window-text";

/** What the locum agrees to and receives: their name, the agenda and the practice's notes. */
export function LocumHandover({ initial }: { initial: Handover }) {
	const t = useTranslations("LocumHandover");
	const trpc = useTRPC();
	const { data: handover } = useQuery({
		...trpc.locumHandover.get.queryOptions({ engagementId: initial.id }),
		initialData: initial,
	});
	const windowText = useWindowText(handover.timeZone);
	if (handover.status === "cancelled") {
		return <p className="max-w-[65ch] text-body text-ink">{t("over.cancelled")}</p>;
	}
	const { access, sheet } = handover;
	return (
		<>
			<NameConsent handover={handover} />
			<PageSection
				id="handover-access"
				title={t("access.locumHeading", { name: handover.replacedName })}
			>
				{access ? (
					<div className="flex flex-col gap-3">
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
							<Badge tone={access.open ? "stamp" : "ink"}>
								{t(`access.state.${accessState(handover)}`)}
							</Badge>
							<p className="text-body text-ink">{t("access.window", windowText(access))}</p>
						</div>
						{access.open ? (
							<p>
								<Link
									href={{
										pathname: PRO_ROUTES.agenda,
										query: { remplacement: handover.id },
									}}
									className="link inline-flex min-h-11 items-center text-body font-semibold"
								>
									{t("access.openAgenda")}
								</Link>
							</p>
						) : null}
						{handover.licenceEnded ? (
							<Notice tone="info" role="none">
								{t("access.locumLicenceEnded")}
							</Notice>
						) : null}
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("access.locumRule")}</p>
					</div>
				) : (
					<p className="max-w-[65ch] text-body text-ink">{t("access.locumNone")}</p>
				)}
			</PageSection>
			<PageSection
				id="handover-sheet"
				title={t("sheet.heading")}
				intro={handover.status === "confirmed" ? t("sheet.locumLead") : undefined}
			>
				{sheet ? (
					<SheetRead sheet={sheet} />
				) : (
					<p className="max-w-[65ch] text-body text-ink">
						{t(handover.status === "confirmed" ? "sheet.empty" : "sheet.gone")}
					</p>
				)}
			</PageSection>
		</>
	);
}

/** Their name on the practice's page: off until they say so, and off again at once. */
function NameConsent({ handover }: { handover: Handover }) {
	const t = useTranslations("LocumHandover.consent");
	const trpc = useTRPC();
	const errorText = useHandoverError();
	const refresh = useHandoverRefresh();
	const save = useMutation(trpc.locumHandover.setNameConsent.mutationOptions());
	const [result, setResult] = useState<Result>(null);
	const confirmed = handover.status === "confirmed";
	const given = save.isPending ? save.variables.consent : handover.nameConsent;
	return (
		<PageSection
			id="handover-consent"
			title={t("heading")}
			intro={t("lead", { name: handover.replacedName })}
		>
			<div className="flex flex-col gap-3">
				{handover.student ? (
					<p className="max-w-[65ch] text-body text-ink">{t("student")}</p>
				) : null}
				{confirmed || handover.nameConsent ? (
					<Switch
						isSelected={given}
						isDisabled={save.isPending}
						onChange={(consent) =>
							save.mutate(
								{ engagementId: handover.id, consent },
								{
									onSuccess: () => {
										setResult({ tone: "success", text: t(consent ? "given" : "withdrawn") });
										void refresh();
									},
									onError: (error) => setResult({ tone: "error", text: errorText(error) }),
								},
							)
						}
					>
						{t("label")}
					</Switch>
				) : null}
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("hint")}</p>
				{handover.published.length > 0 ? (
					<>
						<p className="text-body text-ink">{t("printed")}</p>
						<PublishedDays published={handover.published} />
					</>
				) : null}
				<ActionStatus result={result} />
			</div>
		</PageSection>
	);
}
