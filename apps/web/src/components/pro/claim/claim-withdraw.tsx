"use client";

import { Button, Dialog, DialogTrigger } from "@apercura/ui";
import { useTranslations } from "next-intl";

/** Withdrawing the claim, after a confirmation. A step back: a quiet button, never the accent. */
export function ClaimWithdraw({
	isPending,
	onWithdraw,
}: {
	isPending: boolean;
	onWithdraw: () => void;
}) {
	const t = useTranslations("Claim");
	return (
		<div>
			<DialogTrigger>
				<Button intent="ink" isPending={isPending} pendingLabel={t("pending")}>
					{t("withdraw")}
				</Button>
				<Dialog
					role="alertdialog"
					title={t("withdrawDialog.title")}
					closeLabel={t("withdrawDialog.cancel")}
				>
					{({ close }) => (
						<div className="flex flex-col gap-5">
							<p className="max-w-[60ch] text-body text-ink">{t("withdrawDialog.body")}</p>
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									onPress={() => {
										close();
										onWithdraw();
									}}
								>
									{t("withdrawDialog.confirm")}
								</Button>
								<Button intent="quiet" onPress={close}>
									{t("withdrawDialog.cancel")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			</DialogTrigger>
		</div>
	);
}
