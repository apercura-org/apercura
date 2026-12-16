"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Checkbox, Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useAgendaFormat } from "../agenda-shared";
import { RoundAddress } from "./round-address";
import { type Round, type RoundStop, useDuration, useStopName } from "./round-shared";

/**
 * The stops of the day in order, each after the travel that leads to it. Care at the practice and
 * blocks are there because the round goes around them; only the visits name their patient.
 */
export function RoundStops({
	round,
	saving,
	onMovable,
}: {
	round: Round;
	/** The mark being saved, shown as it will be. */
	saving: { appointmentId: string; movable: boolean } | null;
	onMovable: (stop: RoundStop, movable: boolean) => void;
}) {
	const t = useTranslations("HomeRounds.page");
	const tCommon = useTranslations("Agenda.common");
	const format = useAgendaFormat(round.timeZone);
	const duration = useDuration();
	const stopName = useStopName();

	const leg = (stop: RoundStop, index: number) => {
		if (!stop.travelKnown) {
			return stop.travelMin > 0 ? t("legUnknown", { duration: duration(stop.travelMin) }) : null;
		}
		return t(index === 0 ? "fromPractice" : "leg", { duration: duration(stop.travelMin) });
	};

	return (
		<ol aria-labelledby="round-stops" className="flex flex-col border-rule border-b">
			{round.stops.map((stop, index) => {
				const travel = leg(stop, index);
				const name =
					stop.kind === "visit"
						? stopName(stop)
						: stop.kind === "block"
							? tCommon("block")
							: t("atPractice");
				return (
					<li
						key={stop.id}
						className="flex break-inside-avoid flex-col gap-2 border-rule border-t py-4"
					>
						{travel ? <p className="text-meta text-ink-muted tabular">{travel}</p> : null}
						<div className="grid gap-x-6 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
							<p className="whitespace-nowrap font-semibold text-body text-ink tabular">
								{tCommon("timeRange", {
									start: format.time(stop.startsAt),
									end: format.time(stop.endsAt),
								})}
							</p>
							<div className="flex min-w-0 flex-col gap-1">
								<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-ink">
									<span className="font-semibold">{name}</span>
									{stop.typeName && stop.kind === "visit" ? <span>{stop.typeName}</span> : null}
									{stop.isPending ? <Badge>{t("pending")}</Badge> : null}
								</p>
								{stop.patient ? (
									<>
										<RoundAddress patient={stop.patient} />
										{stop.patient.phone ? (
											<p>
												<a
													href={`tel:${stop.patient.phone}`}
													className="link inline-flex min-h-11 items-center tabular"
												>
													{formatPhoneFr(stop.patient.phone)}
												</a>
											</p>
										) : null}
									</>
								) : null}
								{stop.lateMin > 0 ? (
									<Notice tone="error" role="none">
										{t("late", { duration: duration(stop.lateMin) })}
									</Notice>
								) : null}
								{stop.canMove ? (
									// The label is the same for every visit: the group says which one.
									<fieldset
										aria-label={`${name}, ${format.time(stop.startsAt)}`}
										className="print:hidden"
									>
										<Checkbox
											isSelected={saving?.appointmentId === stop.id ? saving.movable : stop.movable}
											isReadOnly={saving !== null}
											onChange={(movable) => onMovable(stop, movable)}
										>
											{t("movable")}
										</Checkbox>
									</fieldset>
								) : null}
							</div>
						</div>
					</li>
				);
			})}
		</ol>
	);
}
