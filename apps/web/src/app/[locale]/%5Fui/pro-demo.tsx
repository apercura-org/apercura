"use client";

import { WeekGrid, type WeekGridDay, type WeekGridEntry, type WeekGridTone } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { WeekLegend } from "~/components/pro/agenda/week-toolbar";
import { QrCode } from "~/components/pro/qr-code";
import { hhmm } from "~/lib/agenda-time";

/** Three fictitious days of a practice, open 08:30 to 12:30 (09:00 to 12:00 on the third). */
const DAYS = [
	{ key: "2026-11-23", open: [[510, 750]] },
	{ key: "2026-11-24", open: [[510, 750]] },
	{ key: "2026-11-25", open: [[540, 720]] },
] as const;

/** One entry of each kind: confirmed, request, past, block, no-show, booking in progress. */
const ENTRIES: {
	day: number;
	start: number;
	end: number;
	tone: WeekGridTone;
	status: "confirmed" | "pending" | "held" | "completed" | "no_show" | null;
	who?: string;
}[] = [
	{ day: 0, start: 540, end: 570, tone: "booked", status: "confirmed", who: "Exemple Martin" },
	{ day: 0, start: 600, end: 630, tone: "pending", status: "pending", who: "Fictif Bernard" },
	{ day: 1, start: 510, end: 540, tone: "done", status: "completed", who: "Démo Petit" },
	{ day: 1, start: 570, end: 630, tone: "block", status: null },
	{ day: 1, start: 660, end: 690, tone: "absent", status: "no_show", who: "Essai Durand" },
	{ day: 2, start: 600, end: 630, tone: "held", status: "held" },
];

/**
 * The pro area's own pieces: the week grid with one entry of each kind and the closed hours
 * under the hatch, with its legend; the QR code, dark on white in both themes.
 */
export function ProDemo() {
	const t = useTranslations("Agenda.week");
	const tCommon = useTranslations("Agenda.common");
	const tGallery = useTranslations("Gallery");
	const locale = useLocale();
	const [opened, setOpened] = useState<string | null>(null);

	const days = useMemo<WeekGridDay[]>(() => {
		const short = new Intl.DateTimeFormat(locale, {
			weekday: "short",
			day: "numeric",
			timeZone: "UTC",
		});
		const long = new Intl.DateTimeFormat(locale, {
			weekday: "long",
			day: "numeric",
			month: "long",
			timeZone: "UTC",
		});
		return DAYS.map((day) => {
			const date = new Date(`${day.key}T12:00:00Z`);
			return {
				key: day.key,
				label: short.format(date),
				accessibleLabel: long.format(date),
				open: day.open,
			};
		});
	}, [locale]);

	const entries: WeekGridEntry[] = ENTRIES.map((entry, index) => ({
		id: `demo-${index}`,
		day: entry.day,
		startMin: entry.start,
		endMin: entry.end,
		tone: entry.tone,
		title: entry.status ? `${hhmm(entry.start)} Consultation` : tCommon("block"),
		detail: entry.who,
		accessibleLabel: t("entry", {
			day: days[entry.day]?.accessibleLabel ?? "",
			start: hhmm(entry.start),
			end: hhmm(entry.end),
			status: entry.status ? tCommon(`status.${entry.status}`) : tCommon("block"),
		}),
	}));

	return (
		<div className="flex flex-col gap-10">
			<div className="flex flex-col gap-3">
				<h3 className="type-subtitle">{tGallery("domain.weekGrid")}</h3>
				<WeekLegend />
				<WeekGrid
					days={days}
					entries={entries}
					startMin={480}
					endMin={780}
					stepMin={30}
					label={t("gridLabel", { date: days[0]?.accessibleLabel ?? "" })}
					timeColumnLabel={t("timeColumn")}
					formatTime={hhmm}
					freeLabel={(day, minute, open) =>
						t(open ? "free" : "freeClosed", { day: day.accessibleLabel, time: hhmm(minute) })
					}
					onCellAction={() => setOpened(null)}
					onEntryAction={setOpened}
					now={{ day: 1, minute: 615 }}
					nowLabel={t("now")}
				/>
				<p role="status" className="min-h-6 text-meta text-ink-muted">
					{opened ? (entries.find((entry) => entry.id === opened)?.accessibleLabel ?? "") : ""}
				</p>
			</div>
			<div className="flex flex-col gap-3">
				<h3 className="type-subtitle">{tGallery("domain.qr")}</h3>
				<QrCode
					value="https://apercura.org/fr/praticien/exemple-martin-10000000009"
					label={tGallery("domain.qrLabel")}
					size={160}
				/>
			</div>
		</div>
	);
}
