"use client";

import { Button, Form, Radio, RadioGroup, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { spendingCapSchema } from "~/lib/billing-schema";
import { useTRPC } from "~/trpc/client";
import { toNumber } from "../editor/editor-section";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { SaveStatus } from "../save-status";

/** The most a practice accepts to spend on usage over a period, or no limit. */
export function CapForm({
	organizationId,
	capCents,
}: {
	organizationId: string;
	capCents: number | null;
}) {
	const t = useTranslations("Billing.cap");
	const format = useFormatter();
	const trpc = useTRPC();
	const router = useRouter();
	const { form, focusInvalid } = useFocusInvalid();
	const [mode, setMode] = useState(capCents === null ? "none" : "capped");
	const [amount, setAmount] = useState(
		capCents === null ? "" : format.number(capCents / 100, { useGrouping: false }),
	);
	const [isInvalid, setInvalid] = useState(false);
	const save = useMutation(
		trpc.billing.setCap.mutationOptions({
			// The usage printed above says whether the service is stopped at the new cap.
			onSuccess: () => router.refresh(),
		}),
	);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		const cents = mode === "none" ? null : Math.round(toNumber(amount) * 100);
		const parsed = spendingCapSchema.safeParse(cents);
		setInvalid(!parsed.success);
		if (!parsed.success) {
			save.reset();
			focusInvalid();
			return;
		}
		save.mutate({ organizationId, capCents: parsed.data });
	};
	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-xl gap-6">
				<RadioGroup label={t("label")} value={mode} onChange={setMode}>
					<Radio value="none">{t("none")}</Radio>
					<Radio value="capped">{t("capped")}</Radio>
				</RadioGroup>
				{mode === "capped" ? (
					<TextField
						label={t("amount")}
						description={t("amountHint")}
						value={amount}
						onChange={(value) => {
							setAmount(value);
							setInvalid(false);
						}}
						inputMode="decimal"
						maxLength={9}
						isRequired
						isInvalid={isInvalid}
						errorMessage={t("invalid")}
						inputClassName="tabular"
					/>
				) : null}
				<div>
					<Button intent="ink" type="submit" isPending={save.isPending}>
						{t("save")}
					</Button>
				</div>
				<SaveStatus
					result={
						save.isSuccess
							? { tone: "success", text: t("saved") }
							: save.isError
								? { tone: "error", text: t("failed") }
								: null
					}
				/>
			</Form>
		</div>
	);
}
