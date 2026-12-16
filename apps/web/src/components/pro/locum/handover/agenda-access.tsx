"use client";

import { accessWindow, MAX_ACCESS_MARGIN_DAYS } from "@apercura/core/locum";
import { Badge, Button, Dialog, DialogTrigger, ListBoxItem, Notice, Select } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageSection } from "~/components/page-frame";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../../agenda/agenda-shared";
import type { Result } from "../locum-shared";
import {
	accessState,
	type PracticeHandover,
	useHandoverError,
	useHandoverRefresh,
} from "./handover-shared";
import { useWindowText } from "./window-text";

const MARGINS = Array.from({ length: MAX_ACCESS_MARGIN_DAYS + 1 }, (_, days) => days);

/** Opens the replaced practitioner's agenda to the locum for the replacement, or closes it. */
export function AgendaAccess({
	handover,
	organizationId,
	canEngage,
}: {
	handover: PracticeHandover;
	organizationId: string;
	canEngage: boolean;
}) {
	const t = useTranslations("LocumHandover.access");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const errorText = useHandoverError();
	const refresh = useHandoverRefresh();
	const windowText = useWindowText(handover.timeZone);
	const grant = useMutation(trpc.locumHandover.grantAccess.mutationOptions());
	const revoke = useMutation(trpc.locumHandover.revokeAccess.mutationOptions());
	const { id: engagementId, locumName: name, access, licenceEnded } = handover;
	const [margin, setMargin] = useState(access?.marginDays ?? 0);
	const [result, setResult] = useState<Result>(null);
	const chosen = accessWindow({ ...handover, marginDays: margin });
	const chosenText = windowText({ from: chosen.startsAt, until: chosen.expiresAt });
	const callbacks = (done: "granted" | "revoked") => ({
		onSuccess: () => {
			setResult({ tone: "success", text: t(`done.${done}`) });
			void refresh();
		},
		onError: (error: unknown) => setResult({ tone: "error", text: errorText(error) }),
	});

	return (
		<PageSection id="handover-access" title={t("heading")} intro={t("lead", { name })}>
			<div className="flex flex-col gap-4">
				<p className="max-w-[65ch] text-body text-ink">
					{t("scope", { name: handover.replacedName })}
				</p>
				{access ? (
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge tone={access.open ? "stamp" : "ink"}>
							{t(`state.${accessState(handover)}`)}
						</Badge>
						<p className="text-body text-ink">{t("window", windowText(access))}</p>
					</div>
				) : (
					<p className="text-body text-ink">{t(handover.agenda ? "state.none" : "noAgenda")}</p>
				)}
				{licenceEnded && (access || (handover.agenda && handover.status === "confirmed")) ? (
					<Notice tone="info" role="none">
						{t("licenceEnded")}
					</Notice>
				) : null}
				{canEngage && handover.agenda && handover.status === "confirmed" && !licenceEnded ? (
					<div className="flex flex-wrap items-end gap-3">
						<Select
							label={t("margin")}
							description={t("marginHint", { max: MAX_ACCESS_MARGIN_DAYS })}
							selectedKey={String(margin)}
							onSelectionChange={(key) => key !== null && setMargin(Number(key))}
						>
							{MARGINS.map((days) => (
								<ListBoxItem key={days} id={String(days)} textValue={t("marginDays", { days })}>
									{t("marginDays", { days })}
								</ListBoxItem>
							))}
						</Select>
						<DialogTrigger>
							<Button
								intent="ink"
								isPending={grant.isPending}
								isDisabled={access?.marginDays === margin}
							>
								{t(access ? "change" : "grant")}
							</Button>
							<Dialog role="alertdialog" title={t("confirm.title")} closeLabel={tCommon("close")}>
								{({ close }) => (
									<div className="flex flex-col gap-4">
										<p className="text-body text-ink">
											{t("confirm.body", { name, ...chosenText })}
										</p>
										<div className="flex flex-wrap gap-3">
											<Button
												intent="stamp"
												onPress={() => {
													close();
													grant.mutate(
														{ organizationId, engagementId, marginDays: margin },
														callbacks("granted"),
													);
												}}
											>
												{t("confirm.action")}
											</Button>
											<Button intent="ink" onPress={close}>
												{tCommon("close")}
											</Button>
										</div>
									</div>
								)}
							</Dialog>
						</DialogTrigger>
					</div>
				) : null}
				{canEngage && access ? (
					<div>
						<Button
							intent="ink"
							isPending={revoke.isPending}
							onPress={() => revoke.mutate({ organizationId, engagementId }, callbacks("revoked"))}
						>
							{t("revoke")}
						</Button>
					</div>
				) : null}
				<ActionStatus result={result} />
			</div>
		</PageSection>
	);
}
