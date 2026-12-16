"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Button, Dialog, FieldList, FieldRow, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Link } from "~/i18n/navigation";
import { slotParts, slotTime } from "~/lib/slot-format";
import { useTRPCClient } from "~/trpc/client";
import { AppointmentMessages } from "./appointment-messages";
import { bookingErrorCode, type ManagedAppointment, siteAddress } from "./booking-types";
import { ManageReschedule } from "./manage-reschedule";
import { VideoCallLink } from "./video-call-link";

/**
 * The appointment behind the email link, and what the patient can still do online: confirm a
 * practice-typed address, move it, cancel it. Every outcome is announced in the message above,
 * which takes the focus. While a move is under way, its submit is the view's one accent.
 */
export function ManagedAppointmentView({
	token,
	appointment,
	onChanged,
}: {
	token: string;
	appointment: ManagedAppointment;
	onChanged: (appointment: ManagedAppointment) => void;
}) {
	const t = useTranslations("booking.manage");
	const tEmail = useTranslations("booking.email");
	const tVideo = useTranslations("Teleconsultation.place");
	const tTaxonomy = useTranslations("taxonomy");
	const tP = useTranslations("Practitioner");
	const tSms = useTranslations("Sms.manage");
	const locale = useLocale();
	const client = useTRPCClient();
	const [mode, setMode] = useState<"view" | "reschedule">("view");
	const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const [confirmingCancel, setConfirmingCancel] = useState(false);
	const messageRef = useRef<HTMLDivElement>(null);

	const { timeZone, practitioner, site } = appointment;
	const startMs = new Date(appointment.startsAt).getTime();
	const parts = slotParts(startMs, timeZone, locale);
	const title =
		practitioner?.titleCode && tTaxonomy.has(`title.${practitioner.titleCode}` as never)
			? tTaxonomy(`title.${practitioner.titleCode}` as never)
			: null;
	const practitionerName = practitioner
		? [title, practitioner.firstName, practitioner.lastName].filter(Boolean).join(" ")
		: null;
	// A home visit prints its commune, never the street ("À domicile — Lyon").
	const address =
		appointment.location === "home"
			? appointment.homeCommune
				? tEmail("atHomeIn", { commune: appointment.homeCommune })
				: tEmail("atHome")
			: appointment.video
				? tVideo("byVideo")
				: site
					? [site.name, siteAddress(site)].filter(Boolean).join(", ")
					: null;
	const phone = site?.phone ? formatPhoneFr(site.phone) : null;
	const patient = [appointment.patient.firstName, appointment.patient.lastName]
		.filter(Boolean)
		.join(" ");
	const live = appointment.status === "confirmed" || appointment.status === "pending";

	const refresh = async (text: string) => {
		const next = await client.booking.manage.get.mutate({ token });
		onChanged(next);
		setMessage({ tone: "success", text });
		setMode("view");
		requestAnimationFrame(() => messageRef.current?.focus());
	};
	const fail = (error: unknown) => {
		const code = bookingErrorCode(error);
		const known = [
			"TRANSITION_REFUSED",
			"RATE_LIMITED",
			"NOT_FOUND",
			"INVALID_SLOT",
			"BOOKING_DISABLED",
		];
		setMessage({
			tone: "error",
			text: t(`errors.${known.includes(code) ? code : "generic"}` as "errors.generic"),
		});
		requestAnimationFrame(() => messageRef.current?.focus());
	};

	const cancel = useMutation({
		mutationFn: () => client.booking.manage.cancel.mutate({ token }),
		onSuccess: () => refresh(t("cancelled")),
		onError: fail,
		onSettled: () => setConfirmingCancel(false),
	});
	const confirmEmail = useMutation({
		mutationFn: () => client.booking.manage.confirm.mutate({ token }),
		onSuccess: () => refresh(t("confirmEmail.done")),
		onError: fail,
	});
	const declineSms = useMutation({
		mutationFn: () => client.booking.manage.declineSms.mutate({ token }),
		onSuccess: () => refresh(tSms("declined")),
		onError: fail,
	});
	const cutoffHours = appointment.cancellationCutoffMin / 60;
	const cutoffText = Number.isInteger(cutoffHours)
		? t("cutoffPassed", { hours: cutoffHours })
		: t("cutoffPassedMinutes", { minutes: appointment.cancellationCutoffMin });
	const label = (ms: number) => {
		const p = slotParts(ms, timeZone, locale);
		return `${p.dateNoYear}, ${slotTime(p)}`;
	};

	return (
		<div className="flex flex-col gap-8">
			<div ref={messageRef} tabIndex={-1} className="outline-none">
				{message ? (
					<Notice
						tone={message.tone}
						title={message.text}
						role={message.tone === "error" ? "alert" : "status"}
					/>
				) : null}
			</div>

			<section aria-labelledby="appointment-status" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-3">
					<h2 id="appointment-status" className="type-caption text-ink">
						{t("status.label")}
					</h2>
					{/* Stamp Law: a confirmed appointment is booked; every other state is ink. */}
					<Badge tone={appointment.status === "confirmed" ? "stamp" : "ink"}>
						{t(`status.${appointment.status}` as "status.confirmed")}
					</Badge>
				</div>
				{appointment.status === "pending" && appointment.pendingUntil ? (
					<p className="text-body text-ink">
						{t("pendingUntil", { deadline: label(new Date(appointment.pendingUntil).getTime()) })}
					</p>
				) : null}
				<FieldList>
					<FieldRow
						label={t("rows.with")}
						value={
							practitioner && practitionerName ? (
								<Link
									href={{ pathname: "/praticien/[slug]", params: { slug: practitioner.slug } }}
									className="link"
								>
									{practitionerName}
								</Link>
							) : null
						}
						emptyLabel={tP("notProvided")}
					/>
					<FieldRow label={t("rows.date")} value={parts.date} emptyLabel={tP("notProvided")} />
					<FieldRow
						label={t("rows.time")}
						value={<span className="tabular">{slotTime(parts)}</span>}
						emptyLabel={tP("notProvided")}
					/>
					<FieldRow
						label={t("rows.reason")}
						value={appointment.typeName}
						emptyLabel={tP("notProvided")}
					/>
					<FieldRow label={t("rows.place")} value={address} emptyLabel={tP("notProvided")} />
					<FieldRow label={t("rows.patient")} value={patient} emptyLabel={tP("notProvided")} />
				</FieldList>
			</section>

			{appointment.video && appointment.status === "confirmed" ? (
				<VideoCallLink token={token} opensAt={label(appointment.video.opensAt.getTime())} />
			) : null}

			{appointment.needsConfirmation && live ? (
				<section aria-labelledby="confirm-email" className="flex flex-col gap-3">
					<h2 id="confirm-email" className="type-title text-ink">
						{t("confirmEmail.title")}
					</h2>
					<p className="max-w-[60ch] text-body text-ink">{t("confirmEmail.body")}</p>
					<div>
						<Button
							intent={mode === "reschedule" ? "ink" : "stamp"}
							size="lg"
							isPending={confirmEmail.isPending}
							pendingLabel={t("loading")}
							onPress={() => confirmEmail.mutate()}
						>
							{t("confirmEmail.action")}
						</Button>
					</div>
				</section>
			) : null}

			{appointment.smsReminder && live ? (
				<section aria-labelledby="sms-reminder" className="flex flex-col gap-3">
					<h2 id="sms-reminder" className="type-title text-ink">
						{tSms("heading")}
					</h2>
					<p className="max-w-[60ch] text-body text-ink">{tSms("body")}</p>
					<div>
						<Button
							intent="ink"
							size="lg"
							isPending={declineSms.isPending}
							pendingLabel={t("loading")}
							onPress={() => declineSms.mutate()}
						>
							{tSms("decline")}
						</Button>
					</div>
				</section>
			) : null}

			{live ? (
				<section aria-labelledby="manage-actions" className="flex flex-col gap-4">
					<h2 id="manage-actions" className="type-title text-ink">
						{mode === "reschedule" ? t("rescheduleHeading") : t("actions")}
					</h2>
					{!appointment.canCancel ? (
						<Notice tone="info" role="none" title={t("closedNote")}>
							{cutoffText}
							{phone && site?.phone ? (
								<>
									{" "}
									<a href={`tel:${site.phone}`} className="link tabular">
										{t("call", { phone })}
									</a>
								</>
							) : null}
						</Notice>
					) : mode === "view" ? (
						<div className="flex flex-wrap gap-3">
							{appointment.canReschedule ? (
								<Button intent="ink" size="lg" onPress={() => setMode("reschedule")}>
									{t("reschedule")}
								</Button>
							) : null}
							<Button intent="ink" size="lg" onPress={() => setConfirmingCancel(true)}>
								{t("cancel")}
							</Button>
						</div>
					) : (
						<ManageReschedule
							token={token}
							appointmentId={appointment.appointmentId}
							timeZone={timeZone}
							startMs={startMs}
							replacements={appointment.replacements}
							practitionerName={practitionerName ?? ""}
							label={label}
							onMoved={() => refresh(t("rescheduled"))}
							onFailed={fail}
							onCancel={() => setMode("view")}
						/>
					)}
				</section>
			) : practitioner ? (
				<p>
					<Link
						href={{ pathname: "/praticien/[slug]", params: { slug: practitioner.slug } }}
						className="link inline-flex min-h-11 items-center text-body font-semibold"
					>
						{t("bookAgain")}
					</Link>
				</p>
			) : null}

			{appointment.messages ? (
				<AppointmentMessages
					token={token}
					thread={appointment.messages}
					timeZone={timeZone}
					onChanged={(messages) => onChanged({ ...appointment, messages })}
				/>
			) : null}

			<Dialog
				role="alertdialog"
				isOpen={confirmingCancel}
				onOpenChange={setConfirmingCancel}
				title={t("cancelConfirmTitle")}
				closeLabel={t("cancelKeep")}
			>
				<div className="flex flex-col gap-5">
					<p className="text-body text-ink">{t("cancelConfirmBody")}</p>
					<p className="text-body font-semibold text-ink">
						{parts.dateNoYear}, <span className="tabular">{slotTime(parts)}</span>
					</p>
					<div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between [&>*]:w-full [&>*]:justify-center sm:[&>*]:w-auto">
						<Button intent="ink" size="lg" autoFocus onPress={() => setConfirmingCancel(false)}>
							{t("cancelKeep")}
						</Button>
						<Button
							intent="ink"
							size="lg"
							isPending={cancel.isPending}
							pendingLabel={t("loading")}
							onPress={() => cancel.mutate()}
						>
							{t("cancelConfirm")}
						</Button>
					</div>
				</div>
			</Dialog>
		</div>
	);
}
