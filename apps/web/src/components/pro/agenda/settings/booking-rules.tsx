"use client";

import { Button, Form, Switch, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda-shared";
import { type CalendarEditorProps, int } from "./settings-shared";

export function BookingRules({
	organizationId,
	calendar,
	waitlistOffered,
	patientMessagesOffered,
	onChanged,
}: CalendarEditorProps & {
	/** Whether this server has the waiting list: its switch is shown. */
	waitlistOffered: boolean;
	/** Whether it has the messages with patients: their switch is shown. */
	patientMessagesOffered: boolean;
}) {
	const t = useTranslations("Agenda.settings.booking");
	const tMessages = useTranslations("PatientMessages.settings");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const update = useMutation(trpc.calendar.update.mutationOptions());
	const [minNotice, setMinNotice] = useState(String(Math.round(calendar.minNoticeMin / 60)));
	const [horizon, setHorizon] = useState(String(calendar.horizonDays));
	const [step, setStep] = useState(String(calendar.stepMin));
	const [cutoff, setCutoff] = useState(String(Math.round(calendar.cancellationCutoffMin / 60)));
	const [retention, setRetention] = useState(String(calendar.retentionDays));
	const [manual, setManual] = useState(calendar.manualValidation);
	const [newPatients, setNewPatients] = useState(calendar.acceptsNewPatients);
	const [requirePhone, setRequirePhone] = useState(calendar.requirePhone);
	const [askFirstVisit, setAskFirstVisit] = useState(calendar.askFirstVisit);
	const [waitlist, setWaitlist] = useState(calendar.waitlistEnabled);
	const [patientMessages, setPatientMessages] = useState(calendar.patientMessagesEnabled);
	const [instructions, setInstructions] = useState(calendar.publicInstructions ?? "");
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const values = {
		minNotice: int(minNotice),
		horizon: int(horizon),
		step: int(step),
		cutoff: int(cutoff),
		retention: int(retention),
	};
	const invalid = {
		minNotice: !(values.minNotice >= 0 && values.minNotice <= 720),
		horizon: !(values.horizon >= 1 && values.horizon <= 365),
		step: !(values.step >= 5 && values.step <= 240),
		cutoff: !(values.cutoff >= 0 && values.cutoff <= 336),
		retention: !(values.retention >= 30 && values.retention <= 365),
	};

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		if (Object.values(invalid).some(Boolean)) {
			setResult({ tone: "error", text: t("invalid") });
			return;
		}
		update.mutate(
			{
				organizationId,
				calendarId: calendar.id,
				settings: {
					minNoticeMin: values.minNotice * 60,
					horizonDays: values.horizon,
					stepMin: values.step,
					cancellationCutoffMin: values.cutoff * 60,
					retentionDays: values.retention,
					manualValidation: manual,
					acceptsNewPatients: newPatients,
					requirePhone,
					askFirstVisit,
					...(waitlistOffered ? { waitlistEnabled: waitlist } : {}),
					...(patientMessagesOffered ? { patientMessagesEnabled: patientMessages } : {}),
					publicInstructions: instructions.trim() || null,
				},
			},
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("saved") });
					void onChanged();
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};

	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
			<div className="grid gap-4 sm:grid-cols-2">
				<TextField
					label={t("minNotice")}
					description={t("minNoticeHint")}
					value={minNotice}
					onChange={setMinNotice}
					inputMode="numeric"
					isInvalid={invalid.minNotice}
				/>
				<TextField
					label={t("horizon")}
					description={t("horizonHint")}
					value={horizon}
					onChange={setHorizon}
					inputMode="numeric"
					isInvalid={invalid.horizon}
				/>
				<TextField
					label={t("step")}
					value={step}
					onChange={setStep}
					inputMode="numeric"
					isInvalid={invalid.step}
				/>
				<TextField
					label={t("cutoff")}
					value={cutoff}
					onChange={setCutoff}
					inputMode="numeric"
					isInvalid={invalid.cutoff}
				/>
				<TextField
					label={t("retention")}
					description={t("retentionHint")}
					value={retention}
					onChange={setRetention}
					inputMode="numeric"
					isInvalid={invalid.retention}
				/>
			</div>
			<div className="flex flex-col gap-1">
				<Switch isSelected={manual} onChange={setManual}>
					{t("manual")}
				</Switch>
				<p className="ps-12 text-meta text-ink-muted">{t("manualHint")}</p>
				<Switch isSelected={newPatients} onChange={setNewPatients}>
					{t("newPatients")}
				</Switch>
				<Switch isSelected={requirePhone} onChange={setRequirePhone}>
					{t("requirePhone")}
				</Switch>
				<Switch isSelected={askFirstVisit} onChange={setAskFirstVisit}>
					{t("askFirstVisit")}
				</Switch>
				{waitlistOffered ? (
					<>
						<Switch isSelected={waitlist} onChange={setWaitlist}>
							{t("waitlist")}
						</Switch>
						<p className="ps-12 text-meta text-ink-muted">{t("waitlistHint")}</p>
					</>
				) : null}
				{patientMessagesOffered ? (
					<>
						<Switch isSelected={patientMessages} onChange={setPatientMessages}>
							{tMessages("switch")}
						</Switch>
						<p className="ps-12 text-meta text-ink-muted">{tMessages("hint")}</p>
					</>
				) : null}
			</div>
			<TextAreaField
				label={t("instructions")}
				description={t("instructionsHint")}
				value={instructions}
				onChange={setInstructions}
				maxLength={1000}
			/>
			<div>
				<Button type="submit" intent="ink" isPending={update.isPending}>
					{t("save")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</Form>
	);
}
