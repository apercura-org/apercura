"use client";

import {
	BILLING_AGREEMENTS,
	BILLING_SECTORS,
	LIMITS,
	OPTAM_VALUES,
	PAYMENT_METHODS,
} from "@apercura/core";
import {
	Badge,
	Button,
	Checkbox,
	ListBoxItem,
	Radio,
	RadioGroup,
	Select,
	TextField,
} from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { Dispatch, SetStateAction } from "react";
import { EditorSection } from "./editor-section";

export type FeeRow = { key: number; label: string; amount: string; maxAmount: string };

/**
 * Fees and billing: the sector (or the agreement, for the professions without sectors), OPTAM,
 * the Carte Vitale (none of them for the professions without agreement facts), the fees one row
 * each, a note and the payment methods. Online booking needs
 * fees and payment methods; the badge and the hint say so while they are missing.
 */
export function EditorFees({
	sectors,
	agreement = true,
	ameli,
	bookingMissing,
	billingSector,
	onBillingSector,
	optam,
	onOptam,
	carteVitale,
	onCarteVitale,
	fees,
	onFees,
	newFeeKey,
	feesNote,
	onFeesNote,
	payments,
	onPayments,
	issue,
}: {
	sectors: boolean;
	/** The profession has agreement facts: a French osteopath or dietitian states none. */
	agreement?: boolean;
	ameli: boolean;
	bookingMissing: boolean;
	billingSector: string | null;
	onBillingSector: (value: string | null) => void;
	optam: string;
	onOptam: (value: string) => void;
	carteVitale: string;
	onCarteVitale: (value: string) => void;
	fees: FeeRow[];
	onFees: Dispatch<SetStateAction<FeeRow[]>>;
	newFeeKey: () => number;
	feesNote: string;
	onFeesNote: (value: string) => void;
	payments: string[];
	onPayments: Dispatch<SetStateAction<string[]>>;
	issue: (path: string) => string | undefined;
}) {
	const t = useTranslations("Editor");
	const tProfile = useTranslations("Profile");
	const tTaxonomy = useTranslations("taxonomy");
	const setRow = (key: number, patch: Partial<FeeRow>) =>
		onFees((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

	return (
		<EditorSection
			id="editor-fees"
			title={t("fees.title")}
			lead={t("fees.lead")}
			aside={bookingMissing ? <Badge>{t("fees.requiredBadge")}</Badge> : null}
		>
			{ameli && agreement ? (
				<p className="text-meta text-ink-muted">{t("fees.ameliPrefill")}</p>
			) : null}
			{agreement ? (
				<>
					<Select
						label={sectors ? t("fees.sector") : t("fees.agreement")}
						selectedKey={billingSector ?? "none"}
						onSelectionChange={(key) => onBillingSector(key === "none" ? null : String(key))}
					>
						<ListBoxItem id="none">{t("fees.notStated")}</ListBoxItem>
						{sectors
							? BILLING_SECTORS.map((code) => (
									<ListBoxItem key={code} id={code}>
										{tTaxonomy(`billingSector.${code}`)}
									</ListBoxItem>
								))
							: BILLING_AGREEMENTS.map((code) => (
									<ListBoxItem key={code} id={code}>
										{tTaxonomy(`billingAgreement.${code}`)}
									</ListBoxItem>
								))}
					</Select>
					{sectors ? (
						<RadioGroup label={t("fees.optam")} value={optam} onChange={onOptam}>
							<Radio value="none">{t("fees.optamNone")}</Radio>
							{OPTAM_VALUES.map((code) => (
								<Radio key={code} value={code}>
									{tTaxonomy(`optam.${code}`)}
								</Radio>
							))}
						</RadioGroup>
					) : null}
					<RadioGroup label={t("fees.carteVitale")} value={carteVitale} onChange={onCarteVitale}>
						<Radio value="yes">{t("fees.carteVitaleYes")}</Radio>
						<Radio value="no">{t("fees.carteVitaleNo")}</Radio>
						<Radio value="unknown">{t("fees.notStated")}</Radio>
					</RadioGroup>
				</>
			) : null}

			<fieldset className="flex flex-col gap-6">
				<legend className="mb-2 type-subtitle text-ink">{t("fees.itemsTitle")}</legend>
				{fees.length === 0 ? <p className="text-meta text-ink-muted">{t("fees.noItem")}</p> : null}
				{fees.map((row, index) => (
					<div
						key={row.key}
						className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto] sm:items-end"
					>
						<TextField
							label={t("fees.itemLabel", { n: index + 1 })}
							value={row.label}
							onChange={(value) => setRow(row.key, { label: value })}
							maxLength={LIMITS.feeLabel}
							placeholder={t("fees.itemPlaceholder")}
							isInvalid={Boolean(issue(`fees.items.${index}.label`))}
							errorMessage={issue(`fees.items.${index}.label`)}
						/>
						<TextField
							label={t("fees.amount")}
							inputMode="decimal"
							value={row.amount}
							onChange={(value) => setRow(row.key, { amount: value })}
							inputClassName="tabular"
							isInvalid={Boolean(issue(`fees.items.${index}.amount`))}
							errorMessage={issue(`fees.items.${index}.amount`)}
						/>
						<TextField
							label={t("fees.maxAmount")}
							inputMode="decimal"
							value={row.maxAmount}
							onChange={(value) => setRow(row.key, { maxAmount: value })}
							inputClassName="tabular"
							isInvalid={Boolean(issue(`fees.items.${index}.maxAmount`))}
							errorMessage={issue(`fees.items.${index}.maxAmount`)}
						/>
						<Button
							intent="quiet"
							aria-label={t("fees.removeItem", { n: index + 1 })}
							onPress={() => onFees((current) => current.filter((item) => item.key !== row.key))}
						>
							{t("fees.remove")}
						</Button>
					</div>
				))}
				<div>
					<Button
						intent="ink"
						isDisabled={fees.length >= LIMITS.fees}
						onPress={() =>
							onFees((current) => [
								...current,
								{ key: newFeeKey(), label: "", amount: "", maxAmount: "" },
							])
						}
					>
						{t("fees.addItem")}
					</Button>
				</div>
			</fieldset>
			<TextField
				label={t("fees.note")}
				description={t("fees.noteHint")}
				value={feesNote}
				onChange={onFeesNote}
				maxLength={LIMITS.feesNote}
				isInvalid={Boolean(issue("fees.note"))}
				errorMessage={issue("fees.note")}
			/>
			<fieldset className="flex flex-col">
				<legend className="mb-2 type-subtitle text-ink">{t("fees.payments")}</legend>
				{PAYMENT_METHODS.map((method) => (
					<Checkbox
						key={method}
						isSelected={payments.includes(method)}
						onChange={(selected) =>
							onPayments((current) =>
								selected ? [...current, method] : current.filter((item) => item !== method),
							)
						}
					>
						{tProfile(`paymentMethods.${method}`)}
					</Checkbox>
				))}
			</fieldset>
			{bookingMissing ? (
				<p className="max-w-[60ch] text-meta text-ink-muted">{t("fees.requiredHint")}</p>
			) : null}
		</EditorSection>
	);
}
