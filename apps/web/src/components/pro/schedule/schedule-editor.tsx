"use client";

import { NEW_PATIENTS_SHOWN_DAYS } from "@apercura/core/new-patients";
import { ABSENCE_NOTICE_DAYS } from "@apercura/core/schedule";
import { Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { EditorSection } from "../editor/editor-section";
import { AbsencesEditor } from "./absences-editor";
import { ExceptionsEditor } from "./exceptions-editor";
import { HoursEditor } from "./hours-editor";
import { NewPatientsEditor } from "./new-patients-editor";
import type { ScheduleData } from "./schedule-shared";

/**
 * `/pro/horaires`: the usual week at each place, its special hours on given days, whether it takes
 * new patients, then the absences.
 */
export function ScheduleEditor({
	organizationId,
	data,
}: {
	organizationId: string;
	data: ScheduleData;
}) {
	const t = useTranslations("ScheduleEditor");
	const tEditor = useTranslations("Editor");
	return (
		<>
			{data.published ? null : (
				<Notice tone="info" title={tEditor("unpublished.title")} role="none">
					<Link href={PRO_ROUTES.onboarding} className="link">
						{tEditor("unpublished.link")}
					</Link>
				</Notice>
			)}
			{data.places.length > 0 ? (
				<EditorSection
					id="opening-hours"
					title={t("hours.heading")}
					lead={
						<>
							{t("hours.lead")} {data.hasAgenda ? `${t("agenda.hoursNote")} ` : null}
							{t("hours.midnight")}
						</>
					}
				>
					<div className="flex flex-col gap-10">
						{data.places.map((place) => (
							<HoursEditor
								key={place.siteId}
								organizationId={organizationId}
								place={place}
								published={data.published}
							/>
						))}
					</div>
				</EditorSection>
			) : null}
			{data.places.length > 0 ? (
				<EditorSection
					id="special-hours"
					title={t("exceptions.heading")}
					lead={
						<>
							{t("exceptions.lead")}
							{data.hasAgenda ? ` ${t("agenda.exceptionsNote")}` : null}
						</>
					}
				>
					<ExceptionsEditor organizationId={organizationId} data={data} />
				</EditorSection>
			) : null}
			{data.statesNewPatients ? (
				<EditorSection
					id="new-patients"
					title={t("newPatients.heading")}
					lead={t("newPatients.lead", { days: NEW_PATIENTS_SHOWN_DAYS })}
				>
					<div className="flex flex-col gap-10">
						{data.places.map((place) => (
							<NewPatientsEditor
								key={place.siteId}
								organizationId={organizationId}
								place={place}
								published={data.published}
								familyDoctor={data.statesFamilyDoctor}
							/>
						))}
					</div>
				</EditorSection>
			) : null}
			<EditorSection
				id="absences"
				title={t("absences.heading")}
				lead={t("absences.lead", { days: ABSENCE_NOTICE_DAYS })}
			>
				<AbsencesEditor organizationId={organizationId} data={data} />
			</EditorSection>
		</>
	);
}
