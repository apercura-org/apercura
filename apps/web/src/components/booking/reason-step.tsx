"use client";

import { Button, Form, ListBoxItem, Notice, Radio, RadioGroup, Select } from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { type BookingCalendar, communeLabel, siteAddress } from "./booking-types";
import { StepActions } from "./step-actions";

/**
 * The first step: the place (when the practice has several), the reason, and for a home visit
 * the patient's commune among the type's service area.
 */
export function ReasonStep({
	calendars,
	calendarId,
	typeId,
	communeCode,
	onSubmit,
}: {
	calendars: BookingCalendar[];
	calendarId: string | null;
	typeId: string | null;
	communeCode: string | null;
	onSubmit: (calendarId: string, typeId: string, communeCode: string | null) => void;
}) {
	const t = useTranslations("booking.panel");
	const tVideo = useTranslations("Teleconsultation.place");
	const format = useFormatter();
	const [place, setPlace] = useState(calendarId ?? calendars[0]?.id ?? "");
	const [reason, setReason] = useState(typeId ?? "");
	const [commune, setCommune] = useState<string | null>(communeCode);
	const [communeMissing, setCommuneMissing] = useState(false);
	/** Counts the refused submits: each one moves the focus to the commune list, with its error. */
	const [communeAsked, setCommuneAsked] = useState(0);
	const communeField = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (communeAsked > 0) {
			communeField.current?.querySelector("button")?.focus();
		}
	}, [communeAsked]);
	const calendar = calendars.find((item) => item.id === place) ?? calendars[0];
	const chosen = calendar?.types.find((type) => type.id === reason);
	const audience = (value: string) =>
		value === "new" ? t("reason.newOnly") : value === "existing" ? t("reason.existingOnly") : null;

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!calendar || !chosen) {
			return;
		}
		if (chosen.location === "home") {
			// Only a commune of the area can be chosen: the server checks it again before the hold.
			if (!chosen.serviceArea.some((item) => item.code === commune)) {
				setCommuneMissing(true);
				setCommuneAsked((count) => count + 1);
				return;
			}
			onSubmit(calendar.id, chosen.id, commune);
			return;
		}
		onSubmit(calendar.id, chosen.id, null);
	};

	return (
		<Form onSubmit={submit}>
			{calendars.length > 1 ? (
				<RadioGroup
					label={t("reason.place")}
					value={place || null}
					onChange={(value) => {
						setPlace(value);
						setReason("");
					}}
					isRequired
				>
					{calendars.map((item) => (
						<Radio key={item.id} value={item.id}>
							<span className="flex flex-col">
								<span className="font-semibold">{item.siteName ?? siteAddress(item)}</span>
								{item.siteName ? (
									<span className="text-meta text-ink-muted">{siteAddress(item)}</span>
								) : null}
							</span>
						</Radio>
					))}
				</RadioGroup>
			) : null}
			{calendar ? (
				<RadioGroup
					key={calendar.id}
					label={t("reason.type")}
					value={reason || null}
					onChange={(value) => {
						setReason(value);
						setCommuneMissing(false);
					}}
					isRequired
					errorMessage={t("reason.required")}
				>
					{calendar.types.map((type) => (
						<Radio key={type.id} value={type.id}>
							<span className="flex flex-col">
								<span className="font-semibold">{type.name}</span>
								<span className="tabular text-meta text-ink-muted">
									{[
										t("reason.duration", { minutes: type.durationMin }),
										type.location === "home" ? t("reason.atHome") : null,
										type.video ? tVideo("byVideo") : null,
										audience(type.audience),
									]
										.filter(Boolean)
										.join(" · ")}
								</span>
								{type.location === "home" ? (
									<span className="text-meta text-ink-muted">
										{t("reason.area", {
											communes: format.list(
												type.serviceArea.map((item) => item.name),
												{ type: "conjunction" },
											),
										})}
									</span>
								) : null}
							</span>
						</Radio>
					))}
				</RadioGroup>
			) : null}
			{chosen?.location === "home" ? (
				<div ref={communeField}>
					<Select
						key={chosen.id}
						name="address-level2"
						autoComplete="address-level2"
						label={t("reason.commune")}
						description={t("reason.communeHint")}
						placeholder={t("reason.communePlaceholder")}
						selectedKey={commune}
						onSelectionChange={(key) => {
							setCommune(key === null ? null : String(key));
							setCommuneMissing(false);
						}}
						isRequired
						// Checked on submit by the step itself (a native check cannot focus the list).
						validationBehavior="aria"
						isInvalid={communeMissing}
						errorMessage={t("reason.communeRequired")}
					>
						{chosen.serviceArea.map((item) => (
							<ListBoxItem key={item.code} id={item.code} textValue={item.name}>
								{communeLabel(item)}
							</ListBoxItem>
						))}
					</Select>
				</div>
			) : null}
			{calendar?.publicInstructions ? (
				<Notice tone="info" role="none" title={t("reason.instructions")}>
					<p className="whitespace-pre-line">{calendar.publicInstructions}</p>
				</Notice>
			) : null}
			{calendar && (!calendar.acceptsNewPatients || calendar.manualValidation) ? (
				<p className="text-meta text-ink">
					{calendar.acceptsNewPatients ? t("done.pendingNote") : t("reason.noNewPatients")}
				</p>
			) : null}
			<StepActions
				onBack={null}
				primary={
					<Button type="submit" intent="stamp" size="lg">
						{t("continue")}
					</Button>
				}
			/>
		</Form>
	);
}
