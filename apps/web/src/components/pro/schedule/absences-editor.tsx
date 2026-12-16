"use client";

import { ABSENCE_NOTICE_DAYS } from "@apercura/core/schedule";
import { Badge, Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { parseIsoDate } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { absenceMessage, civilDateText } from "~/lib/schedule-text";
import { useTRPC } from "~/trpc/client";
import { type SaveResult, SaveStatus } from "../save-status";
import { AbsenceDialog, type OpenAbsence } from "./absence-dialog";
import { type ScheduleAbsence, type ScheduleData, usePlaceName } from "./schedule-shared";

/** The absences to come and the running ones, as the page words them. */
export function AbsencesEditor({
	organizationId,
	data,
}: {
	organizationId: string;
	data: ScheduleData;
}) {
	const t = useTranslations("ScheduleEditor.absences");
	const tAgenda = useTranslations("ScheduleEditor.agenda");
	const tEditor = useTranslations("Editor");
	const tSchedule = useTranslations("Schedule");
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const placeName = usePlaceName();
	const remove = useMutation(trpc.schedule.deleteAbsence.mutationOptions());
	const [open, setOpen] = useState<OpenAbsence>(null);
	const [result, setResult] = useState<SaveResult>(null);
	const addButton = useRef<HTMLButtonElement>(null);

	const statusOf = ({ phase, startsOn }: ScheduleAbsence) => {
		if (phase === "running") return t("status.running");
		// An unpublished page announces nothing.
		if (!data.published) return null;
		if (phase === "announced") return t("status.announced");
		const shownFrom = parseIsoDate(startsOn)?.subtract({ days: ABSENCE_NOTICE_DAYS });
		return shownFrom
			? t("status.scheduled", { date: civilDateText(shownFrom.toString(), locale) })
			: null;
	};

	const onDelete = (id: number) => {
		setResult(null);
		remove.mutate(
			{ organizationId, id },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("deleted") });
					// The button pressed leaves with its row.
					addButton.current?.focus();
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tEditor("failure.generic") }),
			},
		);
	};

	return (
		<>
			{data.absences.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{data.absences.map((absence) => {
						const { key, values } = absenceMessage(absence, locale, absence.siteId !== null);
						const dates = tSchedule(key, values);
						const place = data.places.find((item) => item.siteId === absence.siteId);
						const status = statusOf(absence);
						return (
							<li
								key={absence.id}
								className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"
							>
								<div className="flex min-w-0 max-w-[60ch] flex-col gap-1">
									<p className="font-display text-body font-semibold text-ink">{dates}</p>
									{data.places.length > 1 ? (
										<p className="text-meta text-ink-muted">
											{place
												? placeName(place)
												: absence.siteId === null
													? t("everyPlace")
													: tEditor("sites.unnamed")}
										</p>
									) : null}
									{absence.note ? <p className="text-meta text-ink">{absence.note}</p> : null}
									{status ? (
										<p>
											<Badge>{status}</Badge>
										</p>
									) : null}
									{data.hasAgenda && !absence.blocksBooking ? (
										<p className="text-meta text-ink-muted">{tAgenda("stillOpen")}</p>
									) : null}
									{absence.appointments > 0 ? (
										<p className="text-meta text-ink">
											{tAgenda("booked", { count: absence.appointments })}{" "}
											<Link href={PRO_ROUTES.agenda} className="link">
												{tAgenda("link")}
											</Link>
										</p>
									) : null}
								</div>
								<div className="-ms-3 flex flex-wrap gap-x-1">
									<Button
										intent="quiet"
										aria-label={`${t("edit")}, ${dates}`}
										aria-haspopup="dialog"
										onPress={() => {
											setResult(null);
											setOpen({ absence });
										}}
									>
										{t("edit")}
									</Button>
									<Button
										intent="quiet"
										aria-label={`${t("delete")}, ${dates}`}
										isPending={remove.isPending && remove.variables?.id === absence.id}
										pendingLabel={tEditor("pending")}
										onPress={() => onDelete(absence.id)}
									>
										{t("delete")}
									</Button>
								</div>
							</li>
						);
					})}
				</ul>
			)}
			<div>
				<Button
					ref={addButton}
					intent="ink"
					aria-haspopup="dialog"
					onPress={() => {
						setResult(null);
						setOpen({ absence: null });
					}}
				>
					{t("add")}
				</Button>
			</div>
			<SaveStatus result={result} />
			<AbsenceDialog
				organizationId={organizationId}
				data={data}
				open={open}
				onClose={() => setOpen(null)}
				onSaved={() => {
					setOpen(null);
					setResult({ tone: "success", text: t("saved") });
					router.refresh();
				}}
			/>
		</>
	);
}
