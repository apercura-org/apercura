"use client";

import type { ContractProfession, ContractSide } from "@apercura/core/locum/contract";
import { Button } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { TextBox } from "~/components/locum-contract/fields";
import type { Act, Contract, ContractApi } from "./contract-shared";

/**
 * Sending the contract to the council of the Ordre, which each side does from its own mailbox:
 * the rule of the profession, the limit, a message ready to send, then the day it was sent.
 */
export function CouncilSection({
	contract,
	council,
	side,
	profession,
	startsOn,
	today,
	longDate,
	canAct,
	api,
	act,
	pending,
}: {
	contract: Contract;
	council: NonNullable<Contract["council"]>;
	side: ContractSide;
	profession: ContractProfession;
	startsOn: string;
	today: string;
	longDate: (date: string) => string;
	canAct: boolean;
	api: ContractApi;
	act: Act;
	pending: boolean;
}) {
	const t = useTranslations("LocumContract.view.council");
	const id = useId();
	const [address, setAddress] = useState("");
	const [sentOn, setSentOn] = useState(today);
	const [problem, setProblem] = useState(false);
	/** A student reads what the other side does: they have no council of their own. */
	const asStudent = council.student && side === "locum";
	const { subject, body } = council.message;
	const mailto = `mailto:${encodeURIComponent(address.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		const invalid = !sentOn || sentOn > today;
		setProblem(invalid);
		if (!invalid)
			void act(() => api.sentToCouncil({ contractId: contract.id, sentOn }), t("saved"));
	};

	return (
		<section aria-labelledby={`${id}-heading`} className="flex flex-col gap-5">
			<h3 id={`${id}-heading`} className="type-subtitle text-ink">
				{t("heading")}
			</h3>
			<div className="flex max-w-[65ch] flex-col gap-3 text-body text-ink">
				<p>{t(`who.${profession}`)}</p>
				{council.student ? <p>{t(`student.${side}`)}</p> : null}
				<p>
					{startsOn > today && !asStudent ? t("before", { date: longDate(startsOn) }) : null}{" "}
					{t("deadline", { date: longDate(council.deadline) })}
				</p>
				{council.student && side === "practice" ? null : (
					<p>
						{council.other ? t("otherSent", { date: longDate(council.other) }) : t("otherNotSent")}
					</p>
				)}
			</div>
			{asStudent ? null : council.mine ? (
				<div className="flex flex-wrap items-center gap-3">
					<p className="text-body text-ink">{t("mineSent", { date: longDate(council.mine) })}</p>
					{canAct ? (
						<Button
							intent="quiet"
							isDisabled={pending}
							onPress={() =>
								void act(
									() => api.sentToCouncil({ contractId: contract.id, sentOn: null }),
									t("undone"),
								)
							}
						>
							{t("undo")}
						</Button>
					) : null}
				</div>
			) : canAct ? (
				<>
					<TextBox
						id={`${id}-address`}
						label={t("address")}
						hint={t("addressHint")}
						value={address}
						onChange={setAddress}
					/>
					<p className="max-w-[65ch] text-body text-ink">
						<a href={mailto} className="link inline-flex min-h-11 items-center font-semibold">
							{t("mail")}
						</a>
						<span className="block">{t("attach")}</span>
					</p>
					<form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
						<TextBox
							id={`${id}-sent`}
							label={t("sentOn")}
							type="date"
							className="w-56"
							error={problem ? t("sentOnInvalid") : undefined}
							value={sentOn}
							onChange={setSentOn}
						/>
						<div>
							<Button intent="ink" type="submit" isPending={pending}>
								{t("save")}
							</Button>
						</div>
					</form>
				</>
			) : null}
		</section>
	);
}
