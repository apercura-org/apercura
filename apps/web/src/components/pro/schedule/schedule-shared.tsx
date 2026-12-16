"use client";

import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import type { AppRouter } from "~/trpc/routers/_app";

export type ScheduleData = inferRouterOutputs<AppRouter>["schedule"]["get"];
export type SchedulePlace = ScheduleData["places"][number];
export type ScheduleAbsence = ScheduleData["absences"][number];

export const addressOf = (place: SchedulePlace) =>
	[place.addressLine, [place.postcode, place.placeName].filter(Boolean).join(" ")]
		.filter(Boolean)
		.join(", ");

/** The name a place goes by here: its own, else its address. */
export function usePlaceName() {
	const t = useTranslations("Editor");
	return (place: SchedulePlace) => place.name ?? (addressOf(place) || t("sites.unnamed"));
}
