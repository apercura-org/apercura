"use client";

import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import type { AppRouter } from "~/trpc/routers/_app";

type Outputs = inferRouterOutputs<AppRouter>;
export type Round = Outputs["homeRounds"]["day"];
export type RoundStop = Round["stops"][number];
export type RoundPatient = NonNullable<RoundStop["patient"]>;

/** "25 min", "1 h 25 min". */
export function useDuration() {
	const t = useTranslations("HomeRounds.page");
	return (minutes: number) =>
		minutes < 60
			? t("minutes", { minutes })
			: t("hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/** The patient's name, or the generic word when the details are gone. */
export function useStopName() {
	const t = useTranslations("Agenda.common");
	return (stop: RoundStop) =>
		[stop.patient?.firstName, stop.patient?.lastName].filter(Boolean).join(" ") || t("patient");
}
