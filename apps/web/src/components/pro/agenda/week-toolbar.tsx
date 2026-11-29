"use client";

import { Button, ChevronLeftIcon, ChevronRightIcon } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/**
 * Above the week grid: the place (when there are several), the week-or-day switch, the paging,
 * then the shown range as the heading and the legend of the tiles.
 */
export function WeekToolbar({
	view,
	onViewChange,
	label,
	onPage,
	onCurrent,
	placeSelect,
}: {
	view: "week" | "day";
	onViewChange: (view: "week" | "day") => void;
	/** The shown range ("Semaine du …", or the day). */
	label: string;
	onPage: (direction: -1 | 1) => void;
	onCurrent: () => void;
	placeSelect: ReactNode;
}) {
	const t = useTranslations("Agenda.week");
	return (
		<>
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="flex flex-wrap items-end gap-4">
					{placeSelect}
					<fieldset className="flex flex-col gap-1">
						<legend className="font-display text-meta font-semibold text-ink">
							{t("viewLabel")}
						</legend>
						{/* The shown view is Astryx's secondary button, pressed; the other its ghost. */}
						<div className="flex gap-1">
							{(["week", "day"] as const).map((option) => (
								<Button
									key={option}
									intent={view === option ? "ink" : "quiet"}
									aria-pressed={view === option}
									onPress={() => onViewChange(option)}
								>
									{option === "week" ? t("viewWeek") : t("viewDay")}
								</Button>
							))}
						</div>
					</fieldset>
				</div>
				<nav aria-label={label} className="flex flex-wrap items-center gap-2">
					<Button
						intent="ink"
						size="icon"
						aria-label={view === "day" ? t("previousDay") : t("previous")}
						onPress={() => onPage(-1)}
					>
						<ChevronLeftIcon className="size-5" />
					</Button>
					<Button intent="ink" onPress={onCurrent}>
						{t("current")}
					</Button>
					<Button
						intent="ink"
						size="icon"
						aria-label={view === "day" ? t("nextDay") : t("next")}
						onPress={() => onPage(1)}
					>
						<ChevronRightIcon className="size-5" />
					</Button>
				</nav>
			</div>
			<div className="flex flex-wrap items-baseline justify-between gap-3">
				<h2 className="type-title text-ink">{label}</h2>
				<WeekLegend />
			</div>
		</>
	);
}

/** The legend: one swatch per kind of tile, drawn as the week grid draws it. */
export function WeekLegend() {
	const t = useTranslations("Agenda.week");
	return (
		<ul
			aria-label={t("legend.label")}
			className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-ink"
		>
			<li className="flex items-center gap-2">
				<span aria-hidden="true" className="inline-block size-4 rounded-field bg-stamp" />
				{t("legend.booked")}
			</li>
			<li className="flex items-center gap-2">
				<span
					aria-hidden="true"
					className="inline-block size-4 rounded-field border-2 border-dashed border-ink"
				/>
				{t("legend.pending")}
			</li>
			<li className="flex items-center gap-2">
				<span
					aria-hidden="true"
					className="inline-block size-4 rounded-field border-2 border-dashed border-field-edge bg-paper-shade"
				/>
				{t("legend.held")}
			</li>
			<li className="flex items-center gap-2">
				<span aria-hidden="true" className="inline-block size-4 rounded-field bg-ink" />
				{t("legend.block")}
			</li>
			<li className="flex items-center gap-2">
				<span
					aria-hidden="true"
					className="closed-hatch inline-block size-4 rounded-field border border-field-edge"
				/>
				{t("legend.closed")}
			</li>
		</ul>
	);
}
