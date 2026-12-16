"use client";

import type { ContractProfession } from "@apercura/core/locum/contract";
import { Button } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { FieldGroup, TextBox } from "~/components/locum-contract/fields";
import { TermsFields, useProblemText } from "~/components/locum-contract/terms-fields";
import { readTerms, termsValues, textProblem } from "~/components/locum-contract/terms-values";
import { CONTRACT_FIELDS } from "~/lib/locum-contract-fields";
import type { Act, Contract, ContractApi, Contracts } from "./contract-shared";
import { useFocusInvalid } from "./use-focus-invalid";

export interface Details {
	address: string;
	council: string;
}

export const detailsReady = ({ address, council }: Details) =>
	!textProblem(address) && !textProblem(council);

/** A party's own address and council, printed in the contract. A student's council is known. */
export function DetailsFields({
	values,
	onChange,
	submitted,
	student = false,
}: {
	values: Details;
	onChange: (values: Details) => void;
	submitted: boolean;
	student?: boolean;
}) {
	const t = useTranslations("LocumContract.form");
	const problemText = useProblemText();
	const error = (value: string) => (submitted ? problemText(textProblem(value)) : undefined);
	return (
		<>
			<TextBox
				id="contract-address"
				label={t(student ? "studentAddress" : "address")}
				error={error(values.address)}
				maxLength={CONTRACT_FIELDS.address}
				value={values.address}
				onChange={(address) => onChange({ ...values, address })}
			/>
			{student ? null : (
				<TextBox
					id="contract-council"
					label={t("council")}
					hint={t("councilHint")}
					error={error(values.council)}
					maxLength={CONTRACT_FIELDS.council}
					value={values.council}
					onChange={(council) => onChange({ ...values, council })}
				/>
			)}
		</>
	);
}

/**
 * The practice's draft: its own details and the terms. The names, the days and the place are the
 * replacement's, shown above and never typed. `draft` is the one in progress, else a new one.
 */
export function ContractDraftForm({
	data,
	profession,
	draft,
	start,
	canPropose,
	api,
	act,
	pending,
}: {
	data: Contracts;
	profession: ContractProfession;
	draft: Contract | null;
	/** What the form starts from: the draft, the contract it amends, or nothing yet. */
	start: Contract["content"] | undefined;
	canPropose: boolean;
	api: NonNullable<ContractApi["practice"]>;
	act: Act;
	pending: boolean;
}) {
	const t = useTranslations("LocumContract.view.draft");
	const [details, setDetails] = useState<Details>({
		address: start?.replaced.address ?? data.facts.replaced.address,
		council: start?.replaced.council ?? "",
	});
	const [terms, setTerms] = useState(() => termsValues(start?.terms ?? data.agreed));
	const [submitted, setSubmitted] = useState(false);
	const { form, focusInvalid } = useFocusInvalid();
	const read = readTerms(profession, terms);

	const submit = (propose: boolean) => {
		setSubmitted(true);
		const ready = read.terms;
		if (!ready || !detailsReady(details)) return focusInvalid();
		void act(
			async () => {
				const saved = await api.save({
					engagementId: data.engagementId,
					draft: draft && { contractId: draft.id, seenAt: draft.seenAt },
					data: { details, terms: ready },
				});
				if (propose) await api.propose(saved);
			},
			t(propose ? "proposed" : "saved"),
		);
	};
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		submit(canPropose);
	};

	return (
		<div ref={form}>
			<form noValidate onSubmit={onSubmit} className="flex flex-col gap-10">
				<FieldGroup legend={t("detailsLegend")}>
					<DetailsFields values={details} onChange={setDetails} submitted={submitted} />
				</FieldGroup>
				<TermsFields
					profession={profession}
					values={terms}
					problems={submitted ? read.problems : {}}
					onChange={(change) => setTerms((current) => ({ ...current, ...change }))}
				/>
				<div className="flex flex-wrap gap-3">
					{canPropose ? (
						<Button intent="stamp" type="submit" isPending={pending}>
							{t("propose")}
						</Button>
					) : null}
					<Button
						intent="ink"
						type={canPropose ? "button" : "submit"}
						isDisabled={pending}
						onPress={canPropose ? () => submit(false) : undefined}
					>
						{t("save")}
					</Button>
				</div>
				{canPropose ? null : (
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("assistant")}</p>
				)}
			</form>
		</div>
	);
}
