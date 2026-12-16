"use client";

import { typedNumber } from "@apercura/core/sms/mobile";
import {
	Button,
	Checkbox,
	Form,
	Notice,
	Radio,
	RadioGroup,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { useTRPCClient } from "~/trpc/client";
import { AltchaCheck, type AltchaHandle } from "./altcha-check";
import type { HeldSlot, PatientDetails } from "./booking-state";
import { BookingSummary, type HomeCommune } from "./booking-summary";
import { type BookingCalendar, type BookingType, bookingErrorCode } from "./booking-types";
import { StepActions } from "./step-actions";

const PHONE = /^\+?[0-9][0-9 .\-()]{5,20}$/;
/** Lines of a street address the server keeps (`normalizeHomeAddress`): 4 at most. */
const MAX_ADDRESS_LINES = 4;
const addressLines = (value: string) =>
	value.split(/\r\n|\r|\n/).filter((line) => line.trim() !== "").length;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * The patient's details, then the hold: the proof of work is solved and the time is held while
 * the emailed code is checked (a taken time leads to the alternatives).
 */
export function DetailsStep({
	calendar,
	type,
	practitionerName,
	slotMs,
	commune,
	details,
	notice,
	onBack,
	onDetails,
	onHeld,
	onTaken,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	practitionerName: string;
	slotMs: number;
	commune: HomeCommune | null;
	details: PatientDetails;
	notice: string | null;
	onBack: () => void;
	onDetails: (details: PatientDetails) => void;
	onHeld: (hold: HeldSlot) => void;
	onTaken: (alternatives: Date[]) => void;
}) {
	const t = useTranslations("booking.panel");
	const tSms = useTranslations("Sms.booking");
	const locale = useLocale();
	const client = useTRPCClient();
	const altcha = useRef<AltchaHandle>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const set = (patch: Partial<PatientDetails>) => onDetails({ ...details, ...patch });
	// Shown from the first mobile number typed, and kept while a digit of it is corrected.
	const [mobileTyped, setMobileTyped] = useState(
		() => details.smsReminder || typedNumber(details.phone) === "mobile",
	);
	const smsOffered = calendar.smsReminderHours !== null && mobileTyped;
	const smsAsked = smsOffered && details.smsReminder;

	const onPhone = (phone: string) => {
		const kind = typedNumber(phone);
		if (kind !== "incomplete") setMobileTyped(kind === "mobile");
		// A complete number that cannot receive a message takes the box and its tick away.
		set({ phone, smsReminder: details.smsReminder && kind !== "other" });
	};

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const website = new FormData(event.currentTarget).get("website");
		setPending(true);
		setError(null);
		try {
			const proof = await altcha.current?.solve();
			if (!proof) {
				setError("PROOF_REQUIRED");
				return;
			}
			const outcome = await client.booking.hold.mutate({
				calendarId: calendar.id,
				typeId: type.id,
				startsAt: new Date(slotMs),
				patient: {
					firstName: details.firstName,
					lastName: details.lastName,
					email: details.email,
					phone: details.phone.trim() ? details.phone : null,
					isNew: details.firstVisit === "" ? null : details.firstVisit === "yes",
					homeAddress:
						type.location === "home" && commune
							? { street: details.address, communeCode: commune.code }
							: null,
				},
				locale,
				idempotencyKey: crypto.randomUUID(),
				...(smsAsked ? { smsReminder: true } : {}),
				altcha: proof,
				...(typeof website === "string" && website ? { website } : {}),
			});
			if (outcome.status === "slot_taken") {
				onTaken(outcome.alternatives);
				return;
			}
			onHeld({
				holdId: outcome.holdId,
				holdToken: outcome.holdToken,
				expiresAt: new Date(outcome.expiresAt),
				sentAt: Date.now(),
			});
		} catch (caught) {
			setError(bookingErrorCode(caught));
		} finally {
			// A solved challenge buys one hold: the next attempt solves a new one.
			altcha.current?.reset();
			setPending(false);
		}
	};

	return (
		<Form onSubmit={(event) => void submit(event)}>
			{notice ? <Notice tone="info">{notice}</Notice> : null}
			<BookingSummary
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={slotMs}
				commune={commune}
			/>
			<p className="max-w-[60ch] text-body text-ink">{t("details.lead")}</p>
			<div className="grid gap-6 sm:grid-cols-2">
				<TextField
					name="given-name"
					label={t("details.firstName")}
					autoComplete="given-name"
					value={details.firstName}
					onChange={(firstName) => set({ firstName })}
					isRequired
					maxLength={100}
					validate={(value) => (value.trim() ? null : t("details.requiredFirstName"))}
				/>
				<TextField
					name="family-name"
					label={t("details.lastName")}
					autoComplete="family-name"
					value={details.lastName}
					onChange={(lastName) => set({ lastName })}
					isRequired
					maxLength={100}
					validate={(value) => (value.trim() ? null : t("details.requiredLastName"))}
				/>
			</div>
			<TextField
				name="email"
				type="email"
				label={t("details.email")}
				description={t("details.emailHint")}
				autoComplete="email"
				inputMode="email"
				value={details.email}
				onChange={(email) => set({ email })}
				isRequired
				maxLength={254}
				validate={(value) => (EMAIL.test(value.trim()) ? null : t("details.invalidEmail"))}
			/>
			<TextField
				name="tel"
				type="tel"
				label={calendar.requirePhone ? t("details.phone") : t("details.phoneOptional")}
				description={t("details.phoneHint")}
				autoComplete="tel"
				inputMode="tel"
				value={details.phone}
				onChange={onPhone}
				isRequired={calendar.requirePhone}
				maxLength={32}
				validate={(value) => {
					if (smsAsked && typedNumber(value) !== "mobile") return tSms("mobileNeeded");
					if (!value.trim() && !calendar.requirePhone) return null;
					return PHONE.test(value.trim()) ? null : t("details.invalidPhone");
				}}
			/>
			{smsOffered ? (
				<Checkbox
					isSelected={details.smsReminder}
					onChange={(smsReminder) => set({ smsReminder })}
					description={tSms("hint")}
				>
					{calendar.smsReminderHours === 48 ? tSms("reminder48") : tSms("reminder24")}
				</Checkbox>
			) : null}
			{type.location === "home" ? (
				<TextAreaField
					name="street-address"
					label={t("details.address")}
					description={t("details.addressHint")}
					autoComplete="street-address"
					rows={2}
					value={details.address}
					onChange={(address) => set({ address })}
					isRequired
					maxLength={300}
					validate={(value) =>
						!value.trim()
							? t("details.requiredAddress")
							: addressLines(value) > MAX_ADDRESS_LINES || value.trim().length > 300
								? t("details.addressTooLong")
								: null
					}
				/>
			) : null}
			{calendar.askFirstVisit ? (
				<RadioGroup
					label={t("details.firstVisit")}
					value={details.firstVisit || null}
					onChange={(value) => set({ firstVisit: value === "yes" ? "yes" : "no" })}
					isRequired
					errorMessage={t("details.requiredFirstVisit")}
				>
					<Radio value="yes">{t("details.firstVisitYes")}</Radio>
					<Radio value="no">{t("details.firstVisitNo")}</Radio>
				</RadioGroup>
			) : null}
			{/* Honeypot: out of sight and out of the tab order, filled only by naive bots. */}
			<div aria-hidden="true" className="absolute -start-[200vw] h-px w-px overflow-hidden">
				<label>
					{t("details.website")}
					<input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
				</label>
			</div>
			<AltchaCheck ref={altcha} />
			<p className="text-meta text-ink-muted">{t("details.privacy")}</p>
			{error ? <Notice tone="error" title={t(`errors.${error}` as "errors.generic")} /> : null}
			<StepActions
				onBack={onBack}
				primary={
					<Button
						type="submit"
						intent="stamp"
						size="lg"
						isPending={pending}
						pendingLabel={t("pending")}
					>
						{t("details.submit")}
					</Button>
				}
			/>
		</Form>
	);
}
