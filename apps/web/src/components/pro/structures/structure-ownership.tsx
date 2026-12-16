"use client";

import { Button, Dialog, Radio, RadioGroup } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";

type Member = { userId: string; name: string; email: string };

/** The owner hands the structure over to someone of its team, or gives its page up. */
export function StructureOwnership({
	organizationId,
	name,
	members,
}: {
	organizationId: string;
	name: string;
	/** The other people of the team. */
	members: Member[];
}) {
	const t = useTranslations("Structures.ownership");
	const tCommon = useTranslations("Agenda.common");
	const router = useRouter();
	const trpc = useTRPC();
	const [chosen, setChosen] = useState<string | null>(null);
	const [asking, setAsking] = useState<"transfer" | "close" | null>(null);
	const [failed, setFailed] = useState(false);
	// Either way the person no longer decides here: back to the list of their structures.
	const outcome = {
		onSuccess: () => {
			router.replace(PRO_ROUTES.structures);
			router.refresh();
		},
		onError: () => {
			setAsking(null);
			setFailed(true);
		},
	};
	const transfer = useMutation(trpc.structures.transfer.mutationOptions(outcome));
	const close = useMutation(trpc.structures.close.mutationOptions(outcome));
	const isPending = transfer.isPending || close.isPending || close.isSuccess;
	const heir = members.find((person) => person.userId === chosen);

	const confirm = () => {
		setFailed(false);
		if (asking === "close") close.mutate({ organizationId });
		else if (heir) transfer.mutate({ organizationId, memberUserId: heir.userId });
	};

	return (
		<section aria-labelledby="structure-ownership" className="flex flex-col gap-8">
			<h2 id="structure-ownership" className="type-title text-ink">
				{t("heading")}
			</h2>
			<div className="flex max-w-[65ch] flex-col gap-4">
				<h3 className="type-subtitle text-ink">{t("transferHeading")}</h3>
				<p className="text-body text-ink">
					{t(members.length > 0 ? "transferLead" : "transferAlone")}
				</p>
				{members.length > 0 ? (
					<>
						<RadioGroup
							label={t("transferTo")}
							value={chosen}
							onChange={setChosen}
							className="wrap-anywhere"
						>
							{members.map((person) => (
								<Radio key={person.userId} value={person.userId}>
									{t("member", { name: person.name, email: person.email })}
								</Radio>
							))}
						</RadioGroup>
						<div>
							<Button intent="ink" isDisabled={!heir} onPress={() => setAsking("transfer")}>
								{t("transfer")}
							</Button>
						</div>
					</>
				) : null}
			</div>
			<div className="flex max-w-[65ch] flex-col gap-4">
				<h3 className="type-subtitle text-ink">{t("closeHeading")}</h3>
				<p className="text-body text-ink">{t("closeLead")}</p>
				<div>
					<Button intent="ink" onPress={() => setAsking("close")}>
						{t("close")}
					</Button>
				</div>
			</div>
			<ActionStatus
				result={failed ? { tone: "error", text: tCommon("failed") } : null}
				className="min-h-0"
			/>
			{asking ? (
				<Dialog
					role="alertdialog"
					title={
						asking === "close"
							? t("closeTitle", { name })
							: t("transferTitle", { name, member: heir?.name ?? "" })
					}
					closeLabel={tCommon("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setAsking(null);
					}}
				>
					{({ close: dismiss }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">
								{t(asking === "close" ? "closeBody" : "transferBody")}
							</p>
							<div className="flex flex-wrap gap-3">
								<Button intent="ink" isPending={isPending} onPress={confirm}>
									{t(asking === "close" ? "closeConfirm" : "transferConfirm")}
								</Button>
								<Button intent="quiet" onPress={dismiss}>
									{t("cancel")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			) : null}
		</section>
	);
}
