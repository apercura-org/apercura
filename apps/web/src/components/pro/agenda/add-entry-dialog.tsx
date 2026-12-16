"use client";

import {
	Button,
	DatePicker,
	Dialog,
	Form,
	ListBoxItem,
	Notice,
	Radio,
	RadioGroup,
	Select,
	TextAreaField,
	TextField,
	TimeField,
} from "@apercura/ui";
import { type CalendarDate, parseTime, type Time } from "@internationalized/date";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { hhmm, localToInstant } from "~/lib/agenda-time";
import { useTRPC } from "~/trpc/client";
import { type AgendaCalendar, errorCode, useAgendaRefresh } from "./agenda-shared";

const toTime = (minutes: number): Time => parseTime(hhmm(Math.min(minutes, 23 * 60 + 59)));
const fromTime = (time: Time | null) => (time ? time.hour * 60 + time.minute : null);

/**
 * Adding to the agenda: an appointment taken by phone (patient name required, email and phone
 * optional) or a blocked time. Staff can add outside the opening hours; the overlap constraint
 * still refuses a taken time.
 */
export function AddEntryDialog({
	organizationId,
	calendar,
	initial,
	isOpen,
	onOpenChange,
	defaultKind = "appointment",
}: {
	organizationId: string;
	calendar: AgendaCalendar;
	/** Date and start (minutes since midnight) the dialog opens on. */
	initial: { date: CalendarDate; minute: number };
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	defaultKind?: "appointment" | "block";
}) {
	const t = useTranslations("Agenda.add");
	const tCommon = useTranslations("Agenda.common");
	const locale = useLocale();
	const trpc = useTRPC();
	const refresh = useAgendaRefresh();
	const activeTypes = calendar.types.filter((type) => type.active);
	const types = activeTypes.length > 0 ? activeTypes : calendar.types;
	const [kind, setKind] = useState<"appointment" | "block">(defaultKind);
	const [date, setDate] = useState<CalendarDate | null>(initial.date);
	const [start, setStart] = useState<Time | null>(toTime(initial.minute));
	const [end, setEnd] = useState<Time | null>(toTime(initial.minute + 30));
	const [typeId, setTypeId] = useState<string | null>(types[0]?.id ?? null);
	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const [email, setEmail] = useState("");
	const [phone, setPhone] = useState("");
	const [street, setStreet] = useState("");
	const [commune, setCommune] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const [submitted, setSubmitted] = useState(false);
	const create = useMutation(trpc.agenda.create.mutationOptions());
	const chosenType = types.find((type) => type.id === typeId);
	const atHome = kind === "appointment" && chosenType?.location === "home";
	// The address of a home visit is optional here, but a street needs its commune and back.
	const addressInvalid = atHome && (street.trim() === "") !== (commune === null);
	const linkLost = kind === "appointment" && chosenType?.video && email.trim() === "";
	const block = useMutation(trpc.agenda.block.mutationOptions());
	const pending = create.isPending || block.isPending;

	const startMin = fromTime(start);
	const endMin = fromTime(end);
	const emailInvalid = email.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
	const phoneInvalid = phone.trim() !== "" && phone.replace(/[^\d]/g, "").length < 9;
	const endInvalid = kind === "block" && startMin !== null && endMin !== null && endMin <= startMin;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setProblem(null);
		if (!date || startMin === null) {
			setProblem(t("invalid"));
			return;
		}
		const startsAt = new Date(localToInstant(date, startMin, calendar.timeZone));
		const done = (result: { status: string }) => {
			if (result.status === "slot_taken") {
				setProblem(t("taken"));
				return;
			}
			void refresh();
			onOpenChange(false);
		};
		const failed = (error: unknown) => {
			const code = errorCode(error);
			setProblem(
				code === "INVALID_INPUT"
					? t("invalid")
					: code === "OUTSIDE_ACCESS"
						? t("outsideAccess")
						: tCommon("failed"),
			);
		};
		if (kind === "block") {
			if (endMin === null || endInvalid) {
				setProblem(t("invalid"));
				return;
			}
			block.mutate(
				{
					organizationId,
					calendarId: calendar.id,
					startsAt,
					endsAt: new Date(localToInstant(date, endMin, calendar.timeZone)),
				},
				{ onSuccess: done, onError: failed },
			);
			return;
		}
		if (!typeId || !firstName.trim() || !lastName.trim() || emailInvalid || phoneInvalid) {
			setProblem(t("invalid"));
			return;
		}
		if (addressInvalid) {
			setProblem(t("invalidAddress"));
			return;
		}
		create.mutate(
			{
				organizationId,
				calendarId: calendar.id,
				typeId,
				startsAt,
				patient: {
					firstName: firstName.trim(),
					lastName: lastName.trim(),
					email: email.trim() || null,
					phone: phone.trim() || null,
					homeAddress:
						atHome && street.trim() && commune
							? { street: street.trim(), communeCode: commune }
							: null,
				},
				locale,
				idempotencyKey: crypto.randomUUID(),
			},
			{ onSuccess: done, onError: failed },
		);
	};

	return (
		<Dialog
			title={t("title")}
			closeLabel={tCommon("close")}
			isOpen={isOpen}
			onOpenChange={onOpenChange}
		>
			<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
				<RadioGroup
					label={t("kindLabel")}
					value={kind}
					onChange={(value) => setKind(value as "appointment" | "block")}
				>
					<Radio value="appointment">{t("kindAppointment")}</Radio>
					<Radio value="block">{t("kindBlock")}</Radio>
				</RadioGroup>
				<div className="grid gap-4 sm:grid-cols-2">
					<DatePicker
						label={t("date")}
						value={date}
						onChange={setDate}
						isRequired
						granularity="day"
						className="sm:col-span-2"
					/>
					<TimeField
						label={t("start")}
						value={start}
						onChange={setStart}
						isRequired
						hourCycle={24}
					/>
					{kind === "block" ? (
						<TimeField
							label={t("end")}
							value={end}
							onChange={setEnd}
							isRequired
							hourCycle={24}
							isInvalid={submitted && endInvalid}
							errorMessage={t("endBeforeStart")}
						/>
					) : (
						<Select
							label={t("type")}
							selectedKey={typeId}
							onSelectionChange={(key) => setTypeId(key === null ? null : String(key))}
							isRequired
						>
							{types.map((type) => (
								<ListBoxItem key={type.id} id={type.id} textValue={type.name}>
									{t("typeOption", { name: type.name, minutes: type.durationMin })}
								</ListBoxItem>
							))}
						</Select>
					)}
				</div>
				{kind === "appointment" ? (
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label={t("firstName")}
							value={firstName}
							onChange={setFirstName}
							isRequired
							maxLength={100}
							autoComplete="off"
							isInvalid={submitted && !firstName.trim()}
							errorMessage={t("required")}
						/>
						<TextField
							label={t("lastName")}
							value={lastName}
							onChange={setLastName}
							isRequired
							maxLength={100}
							autoComplete="off"
							isInvalid={submitted && !lastName.trim()}
							errorMessage={t("required")}
						/>
						<TextField
							label={t("email")}
							description={t("emailHint")}
							type="email"
							value={email}
							onChange={setEmail}
							maxLength={254}
							autoComplete="off"
							isInvalid={submitted && emailInvalid}
							errorMessage={t("invalidEmail")}
							className="sm:col-span-2"
						/>
						<TextField
							label={t("phone")}
							type="tel"
							value={phone}
							onChange={setPhone}
							maxLength={32}
							autoComplete="off"
							isInvalid={submitted && phoneInvalid}
							errorMessage={t("invalidPhone")}
						/>
						{atHome && chosenType ? (
							<>
								<TextAreaField
									label={t("address")}
									description={t("addressHint")}
									value={street}
									onChange={setStreet}
									rows={2}
									maxLength={300}
									autoComplete="off"
									isInvalid={submitted && addressInvalid && street.trim() === ""}
									errorMessage={t("invalidAddress")}
									className="sm:col-span-2"
								/>
								<Select
									label={t("commune")}
									selectedKey={commune}
									onSelectionChange={(key) => setCommune(key === null ? null : String(key))}
									isInvalid={submitted && addressInvalid && commune === null}
									errorMessage={t("invalidAddress")}
								>
									{chosenType.serviceArea.map((item) => (
										<ListBoxItem key={item.code} id={item.code} textValue={item.name}>
											{item.name}
										</ListBoxItem>
									))}
								</Select>
							</>
						) : null}
					</div>
				) : null}
				{linkLost ? <Notice>{t("videoWithoutEmail")}</Notice> : null}
				{problem ? <Notice tone="error">{problem}</Notice> : null}
				<div className="flex flex-wrap gap-3">
					<Button intent="stamp" type="submit" isPending={pending} pendingLabel={t("pending")}>
						{kind === "block" ? t("submitBlock") : t("submit")}
					</Button>
				</div>
			</Form>
		</Dialog>
	);
}
