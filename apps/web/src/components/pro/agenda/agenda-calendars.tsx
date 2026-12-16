"use client";

import { Button, ListBoxItem, Notice, Select } from "@apercura/ui";
import { useQueries } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import { type AgendaCalendar, placeName } from "./agenda-shared";
import { readTogether } from "./read-together";

/** A structure that runs an agenda for the signed-in practitioner (`getProContext`). */
export interface HostedOrganization {
	organizationId: string;
	structureName: string;
}

export const NO_STRUCTURE: readonly HostedOrganization[] = [];

/**
 * The calendars of several organizations at once, each with the one its entries are read and
 * changed through: a practitioner's own, then those a structure runs for them.
 */
export function useAgendaCalendars(organizationIds: readonly string[]) {
	const trpc = useTRPC();
	return useQueries({
		queries: organizationIds.map((organizationId) =>
			trpc.agenda.calendars.queryOptions({ organizationId }),
		),
		combine: (results) => ({
			...readTogether(results, organizationIds),
			refetch: () => Promise.all(results.map((result) => result.refetch())),
			calendars: results.flatMap((result, index) =>
				(result.data ?? []).map((calendar) => ({
					...calendar,
					organizationId: organizationIds[index] ?? "",
				})),
			),
		}),
	});
}

/** Says which structures' agendas are missing from what is shown. */
export function UnreadAgendas({
	hosted,
	unread,
	onRetry,
}: {
	hosted: readonly HostedOrganization[];
	unread: readonly string[];
	onRetry: () => void;
}) {
	const t = useTranslations("StructureAgendas.agenda");
	const tCommon = useTranslations("Agenda.common");
	const missing = hosted.filter((structure) => unread.includes(structure.organizationId));
	if (missing.length === 0) {
		return null;
	}
	return (
		<Notice tone="error">
			{missing.map(({ organizationId, structureName }) => (
				<p key={organizationId}>{t("unread", { name: structureName })}</p>
			))}
			<Button intent="quiet" onPress={onRetry}>
				{tCommon("retry")}
			</Button>
		</Notice>
	);
}

/** The professional whose agenda it is, as a structure's team names them. */
export const professionalName = ({ practitioner }: AgendaCalendar) =>
	`${practitioner.firstName} ${practitioner.lastName}`.trim();

/**
 * Nothing can be added: the structure no longer runs this agenda. Seen from the structure
 * (`byProfessional`), one without an agreement is over; from a practice, it is an ordinary one.
 */
export const isOver = (calendar: AgendaCalendar, byProfessional: boolean) =>
	calendar.hosting === "ending" || (byProfessional && calendar.hosting !== "accepted");

/** A calendar picker when the practice has several places, or the structure several professionals. */
export function CalendarSelect({
	calendars,
	value,
	onChange,
	byProfessional = false,
}: {
	calendars: readonly AgendaCalendar[];
	value: string;
	onChange: (id: string) => void;
	byProfessional?: boolean;
}) {
	const t = useTranslations("Agenda.common");
	const tAgendas = useTranslations("StructureAgendas.agenda");
	if (calendars.length < 2) {
		return null;
	}
	return (
		<Select
			label={byProfessional ? tAgendas("professional") : t("placeLabel")}
			selectedKey={value}
			onSelectionChange={(key) => key !== null && onChange(String(key))}
			className="max-w-sm"
		>
			{calendars.map((calendar) => {
				const name = placeName(calendar, t("placeLabel"));
				const label = byProfessional
					? professionalName(calendar)
					: calendar.placeName
						? t("placeOption", { place: name, city: calendar.placeName })
						: name;
				return (
					<ListBoxItem key={calendar.id} id={calendar.id} textValue={label}>
						{label}
					</ListBoxItem>
				);
			})}
		</Select>
	);
}
