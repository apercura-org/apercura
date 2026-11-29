"use client";

import type { inferRouterOutputs } from "@trpc/server";
import type { ReactNode } from "react";
import type { AppRouter } from "~/trpc/routers/_app";

export type Overview = inferRouterOutputs<AppRouter>["calendar"]["overview"];
export type Calendar = Overview["calendars"][number];
export type AppointmentType = Calendar["types"][number];
export type AreaCommune = AppointmentType["serviceArea"][number];

/** What every editor of a calendar's settings is given. */
export interface CalendarEditorProps {
	organizationId: string;
	calendar: Calendar;
	onChanged: () => Promise<unknown>;
}

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const WORKDAYS = [1, 2, 3, 4, 5] as const;

/** A whole number typed in a field, or NaN. */
export const int = (value: string) => {
	const parsed = Number(value.trim());
	return value.trim() !== "" && Number.isInteger(parsed) ? parsed : Number.NaN;
};

/** A section of the settings: its heading, one line saying what follows, then its content. */
export function SettingsSection({
	id,
	title,
	lead,
	children,
}: {
	id: string;
	title: string;
	lead?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<h2 id={id} className="type-title text-ink">
					{title}
				</h2>
				{lead ? <p className="max-w-[65ch] text-meta text-ink-muted">{lead}</p> : null}
			</div>
			{children}
		</section>
	);
}
