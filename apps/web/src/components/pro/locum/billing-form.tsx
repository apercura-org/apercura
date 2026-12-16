"use client";

import { Button, Checkbox, Form, TextField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { billingDetailsSchema, STATEMENT_FIELDS } from "~/lib/locum-statement-schema";
import { type BillingDetails, useStatementAction, useStatementApi } from "./statement-shared";
import { useFocusInvalid } from "./use-focus-invalid";

/** Who the fee notes are from: typed once, kept for the next ones. */
export function BillingForm({
	initial,
	organizationId,
}: {
	initial: BillingDetails | null;
	/** Set on the practice's side. */
	organizationId: string | null;
}) {
	const t = useTranslations("Locum.statements.billing");
	const api = useStatementApi(organizationId);
	const action = useStatementAction();
	const { form, focusInvalid } = useFocusInvalid();
	const [name, setName] = useState(initial?.name ?? "");
	const [soleTrader, setSoleTrader] = useState(initial?.soleTrader ?? false);
	const [addressLine, setAddressLine] = useState(initial?.addressLine ?? "");
	const [postcode, setPostcode] = useState(initial?.postcode ?? "");
	const [town, setTown] = useState(initial?.town ?? "");
	const [siren, setSiren] = useState(initial?.siren ?? "");
	const [submitted, setSubmitted] = useState(false);
	const parsed = billingDetailsSchema.safeParse({
		name,
		soleTrader,
		addressLine,
		postcode,
		town,
		siren,
	});
	const issues = new Set(parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]));
	const wrong = (field: string) => submitted && issues.has(field);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		void action.run(() => api.saveBilling({ data: parsed.data }), { done: t("saved") });
	};
	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-6">
				<TextField
					label={t("name")}
					description={t("nameHint")}
					value={name}
					onChange={setName}
					maxLength={STATEMENT_FIELDS.name}
					isRequired
					isInvalid={wrong("name")}
					errorMessage={t("required")}
				/>
				<div className="flex flex-col gap-1">
					<Checkbox isSelected={soleTrader} onChange={setSoleTrader}>
						{t("soleTrader")}
					</Checkbox>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("soleTraderHint")}</p>
				</div>
				<AddressFields
					values={{ addressLine, postcode, town }}
					onChange={{ addressLine: setAddressLine, postcode: setPostcode, town: setTown }}
					wrong={wrong}
				/>
				<TextField
					label={t("siren")}
					description={t("sirenHint")}
					value={siren}
					onChange={setSiren}
					inputMode="numeric"
					maxLength={14}
					isRequired
					isInvalid={wrong("siren")}
					errorMessage={t("sirenInvalid")}
					inputClassName="tabular"
				/>
				<div>
					<Button intent="stamp" type="submit" isPending={action.isPending}>
						{t("save")}
					</Button>
				</div>
				{action.status}
			</Form>
		</div>
	);
}

type Address = Record<"addressLine" | "postcode" | "town", string>;

/** A postal address in France, for the issuer and for the client. */
export function AddressFields({
	values,
	onChange,
	wrong,
}: {
	values: Address;
	onChange: Record<keyof Address, (value: string) => void>;
	wrong: (field: string) => boolean;
}) {
	const t = useTranslations("Locum.statements.billing");
	return (
		<>
			<TextField
				label={t("addressLine")}
				value={values.addressLine}
				onChange={onChange.addressLine}
				maxLength={STATEMENT_FIELDS.addressLine}
				isRequired
				isInvalid={wrong("addressLine")}
				errorMessage={t("required")}
			/>
			<div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
				<TextField
					label={t("postcode")}
					value={values.postcode}
					onChange={onChange.postcode}
					inputMode="numeric"
					maxLength={5}
					isRequired
					isInvalid={wrong("postcode")}
					errorMessage={t("postcodeInvalid")}
				/>
				<TextField
					label={t("town")}
					value={values.town}
					onChange={onChange.town}
					maxLength={STATEMENT_FIELDS.town}
					isRequired
					isInvalid={wrong("town")}
					errorMessage={t("required")}
				/>
			</div>
		</>
	);
}
