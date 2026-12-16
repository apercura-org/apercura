"use client";

import { Button, Dialog, DialogTrigger } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError } from "./locum-shared";

/** Takes back a licence nobody has decided on yet. */
export function LicenceWithdraw() {
	const t = useTranslations("Locum.licence.withdraw");
	const tAgenda = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const router = useRouter();
	const [result, setResult] = useState<Result>(null);
	const withdraw = useMutation(
		trpc.locum.licence.withdraw.mutationOptions({
			onSuccess: () => document.getElementById("main")?.focus(),
			onError: (error) => setResult({ tone: "error", text: errorText(error) }),
			onSettled: () => router.refresh(),
		}),
	);
	return (
		<div className="flex flex-col items-start gap-3">
			<DialogTrigger>
				<Button intent="ink" isPending={withdraw.isPending} pendingLabel={t("pending")}>
					{t("action")}
				</Button>
				<Dialog role="alertdialog" title={t("title")} closeLabel={tAgenda("close")}>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">{t("body")}</p>
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									onPress={() => {
										close();
										withdraw.mutate();
									}}
								>
									{t("confirm")}
								</Button>
								<Button intent="ink" onPress={close}>
									{tAgenda("keep")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			</DialogTrigger>
			<ActionStatus result={result} />
		</div>
	);
}
