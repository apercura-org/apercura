"use client";

import type { NewPatientsStatus } from "@apercura/core/new-patients";
import { Button, Form, Notice, Radio, RadioGroup } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { newPatientsKey } from "~/lib/new-patients-text";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { civilDateText } from "~/lib/schedule-text";
import { useTRPC } from "~/trpc/client";
import { type SaveResult, SaveStatus } from "../save-status";
import { addressOf, type SchedulePlace, usePlaceName } from "./schedule-shared";

type Statement = { status: NewPatientsStatus; asFamilyDoctor: boolean | null };
type Choice = ReturnType<typeof newPatientsKey> | "unstated";

const STATEMENTS: Record<Exclude<Choice, "unstated">, Statement> = {
	open: { status: "open", asFamilyDoctor: null },
	familyDoctor: { status: "open", asFamilyDoctor: true },
	notFamilyDoctor: { status: "open", asFamilyDoctor: false },
	waitingList: { status: "waiting_list", asFamilyDoctor: null },
	closed: { status: "closed", asFamilyDoctor: null },
};

/** Whether one place takes new patients: chosen and saved, or confirmed as it stands. */
export function NewPatientsEditor({
	organizationId,
	place,
	published,
	familyDoctor,
}: {
	organizationId: string;
	place: SchedulePlace;
	published: boolean;
	/** A general practitioner in France also says whether it is as their family doctor. */
	familyDoctor: boolean;
}) {
	const t = useTranslations("ScheduleEditor.newPatients");
	const tAgenda = useTranslations("ScheduleEditor.agenda");
	const tEditor = useTranslations("Editor");
	const tStatement = useTranslations("Schedule.newPatients");
	const tAlerts = useTranslations("NewPatientAlerts.pro");
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const save = useMutation(trpc.schedule.saveNewPatients.mutationOptions());
	const stated = place.newPatients;
	const [choice, setChoice] = useState<Choice>(
		stated ? newPatientsKey(stated.status, stated.asFamilyDoctor) : "unstated",
	);
	const [result, setResult] = useState<SaveResult>(null);
	const choices: Exclude<Choice, "unstated">[] = [
		...(familyDoctor ? (["familyDoctor", "notFamilyDoctor"] as const) : (["open"] as const)),
		"waitingList",
		"closed",
	];

	const send = (statement: Statement | null) =>
		save.mutate(
			{
				organizationId,
				siteId: place.siteId,
				status: statement?.status ?? null,
				asFamilyDoctor: statement?.asFamilyDoctor ?? null,
			},
			{
				onSuccess: () => {
					setResult({ tone: "success", text: tEditor(published ? "saved" : "savedDraft") });
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tEditor("failure.generic") }),
			},
		);

	const onSave = (event: FormEvent) => {
		event.preventDefault();
		send(choice === "unstated" ? null : STATEMENTS[choice]);
	};

	const headingId = `new-patients-${place.siteId}`;
	const address = addressOf(place);
	const dates = stated
		? {
				date: civilDateText(stated.statedOn, locale),
				until: civilDateText(stated.shownUntil, locale),
			}
		: null;
	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h3 id={headingId} className="type-subtitle text-ink">
					{placeName(place)}
				</h3>
				{place.name && address ? <p className="text-meta text-ink-muted">{address}</p> : null}
				{place.asking === null ? null : (
					<p className="max-w-[60ch] text-meta text-ink-muted">
						{tAlerts("asking", { count: place.asking })}
					</p>
				)}
			</div>
			{stated && dates ? (
				<div className="flex flex-col items-start gap-3">
					<p className="max-w-[60ch] text-body text-ink">
						<span className="font-semibold">
							{tStatement(newPatientsKey(stated.status, stated.asFamilyDoctor))}
						</span>
						{" · "}
						{t(stated.lapsed ? "lapsed" : "until", dates)}
					</p>
					<Button
						isDisabled={save.isPending}
						aria-describedby={headingId}
						onPress={() => {
							// What is stated, whatever is chosen below and not saved yet.
							setChoice(newPatientsKey(stated.status, stated.asFamilyDoctor));
							send(stated);
						}}
					>
						{t("confirm")}
					</Button>
				</div>
			) : null}
			{stated && place.agendaDisagrees ? (
				<Notice
					tone="info"
					title={tAgenda(stated.status === "open" ? "newPatientsRefused" : "newPatientsAccepted")}
					role="none"
					className="max-w-[60ch]"
				>
					<Link href={PRO_ROUTES.agendaSettings} className="link">
						{tAgenda("newPatientsLink")}
					</Link>
				</Notice>
			) : null}
			<Form onSubmit={onSave} aria-labelledby={headingId} className="flex flex-col gap-5">
				<RadioGroup
					label={t("question")}
					value={choice}
					onChange={(value) => {
						setResult(null);
						setChoice(value as Choice);
					}}
				>
					{[
						...choices.map((value) => (
							<Radio key={value} value={value}>
								{tStatement(value)}
							</Radio>
						)),
						<Radio key="unstated" value="unstated">
							{t("unstated")}
						</Radio>,
					]}
				</RadioGroup>
				<div>
					<Button
						type="submit"
						intent="stamp"
						isPending={save.isPending}
						pendingLabel={tEditor("pending")}
					>
						{t("save")}
					</Button>
				</div>
				<SaveStatus result={result} />
			</Form>
		</section>
	);
}
