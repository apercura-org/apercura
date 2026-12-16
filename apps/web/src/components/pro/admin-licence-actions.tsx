"use client";

import {
	Button,
	Checkbox,
	DatePicker,
	Form,
	ListBoxItem,
	Notice,
	Radio,
	RadioGroup,
	Select,
	TextAreaField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { parseIsoDate } from "~/lib/agenda-time";
import {
	COUNCIL_CHANNELS,
	LICENCE_FIELDS,
	licenceApprovalSchema,
} from "~/lib/locum-licence-schema";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { useFocusInvalid } from "./locum/use-focus-invalid";

const REASON_MIN = 3;

/** Approve, with the two checks and how the council answered, or refuse with a reason. */
export function LicenceDecision({
	id,
	today,
	approvable,
}: {
	id: string;
	/** Today where the councils are: no confirmation comes after it. */
	today: string;
	approvable: boolean;
}) {
	const t = useTranslations("Admin.licence");
	const router = useRouter();
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const [decision, setDecision] = useState(approvable ? "approve" : "refuse");
	const [documentChecked, setDocumentChecked] = useState(false);
	const [councilChecked, setCouncilChecked] = useState(false);
	const [channel, setChannel] = useState<string | null>(null);
	const [confirmedOn, setConfirmedOn] = useState<string | null>(null);
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const done = () => {
		router.push(PRO_ROUTES.adminLicences);
		router.refresh();
	};
	const approve = useMutation(trpc.admin.licences.approve.mutationOptions({ onSuccess: done }));
	const refuse = useMutation(trpc.admin.licences.refuse.mutationOptions({ onSuccess: done }));
	const approval = licenceApprovalSchema.safeParse({
		documentChecked,
		councilChecked,
		channel,
		confirmedOn,
	});
	const invalid = new Set(
		approval.success ? [] : approval.error.issues.map((issue) => issue.path[0]),
	);
	const wrong = (field: string) => submitted && invalid.has(field);
	const reasonShort = reason.trim().length < REASON_MIN;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (decision === "approve") {
			if (approval.success) approve.mutate({ id, approval: approval.data });
			else focusInvalid();
			return;
		}
		if (reasonShort) focusInvalid();
		else refuse.mutate({ id, reason: reason.trim() });
	};

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-5">
				<RadioGroup
					label={t("decision")}
					value={decision}
					onChange={(value) => {
						setDecision(value);
						setSubmitted(false);
					}}
				>
					<Radio value="approve" isDisabled={!approvable}>
						{t("approve")}
					</Radio>
					<Radio value="refuse">{t("refuse")}</Radio>
				</RadioGroup>
				{decision === "approve" ? (
					<>
						<Checkbox
							isSelected={documentChecked}
							onChange={setDocumentChecked}
							isInvalid={wrong("documentChecked")}
							errorMessage={t("checkRequired")}
						>
							{t("documentCheck")}
						</Checkbox>
						<Checkbox
							isSelected={councilChecked}
							onChange={setCouncilChecked}
							isInvalid={wrong("councilChecked")}
							errorMessage={t("checkRequired")}
						>
							{t("councilCheck")}
						</Checkbox>
						<div className="grid gap-4 sm:grid-cols-2">
							<Select
								label={t("channel")}
								placeholder={t("choose")}
								selectedKey={channel}
								onSelectionChange={(key) => setChannel(key === null ? null : String(key))}
								isRequired
								isInvalid={wrong("channel")}
								errorMessage={t("channelRequired")}
							>
								{COUNCIL_CHANNELS.map((item) => (
									<ListBoxItem key={item} id={item}>
										{t(`channels.${item}`)}
									</ListBoxItem>
								))}
							</Select>
							<DatePicker
								label={t("confirmedOn")}
								onChange={(date) => setConfirmedOn(date?.toString() ?? null)}
								maxValue={parseIsoDate(today) ?? undefined}
								isRequired
								isInvalid={wrong("confirmedOn")}
								errorMessage={t("confirmedOnRequired")}
							/>
						</div>
					</>
				) : (
					<ReasonField value={reason} onChange={setReason} isInvalid={submitted && reasonShort} />
				)}
				{approve.isError || refuse.isError ? (
					<Notice tone="error" title={t("decisionFailed")} />
				) : null}
				<div>
					<Button
						type="submit"
						intent={decision === "approve" ? "stamp" : "ink"}
						isPending={approve.isPending || refuse.isPending}
						pendingLabel={t("saving")}
					>
						{decision === "approve" ? t("approveAction") : t("refuseAction")}
					</Button>
				</div>
			</Form>
		</div>
	);
}

/** Ends an approved licence before its last day; the person reads why. */
export function LicenceRevocation({ id }: { id: string }) {
	const t = useTranslations("Admin.licence");
	const router = useRouter();
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const revoke = useMutation(
		trpc.admin.licences.revoke.mutationOptions({ onSuccess: () => router.refresh() }),
	);
	const reasonShort = reason.trim().length < REASON_MIN;
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (reasonShort) focusInvalid();
		else revoke.mutate({ id, reason: reason.trim() });
	};
	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-5">
				<ReasonField value={reason} onChange={setReason} isInvalid={submitted && reasonShort} />
				{revoke.isError ? <Notice tone="error" title={t("decisionFailed")} /> : null}
				<div>
					<Button
						type="submit"
						intent="ink"
						isPending={revoke.isPending}
						pendingLabel={t("saving")}
					>
						{t("revokeAction")}
					</Button>
				</div>
			</Form>
		</div>
	);
}

function ReasonField({
	value,
	onChange,
	isInvalid,
}: {
	value: string;
	onChange: (value: string) => void;
	isInvalid: boolean;
}) {
	const t = useTranslations("Admin.licence");
	return (
		<TextAreaField
			label={t("reason")}
			description={t("reasonHint")}
			value={value}
			onChange={onChange}
			rows={3}
			maxLength={LICENCE_FIELDS.reason}
			isRequired
			isInvalid={isInvalid}
			errorMessage={t("reasonInvalid")}
		/>
	);
}
