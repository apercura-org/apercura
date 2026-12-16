"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { errorCode } from "../../agenda/agenda-shared";
import { useLocumError } from "../locum-shared";

type Outputs = inferRouterOutputs<AppRouter>["locumHandover"];
export type PracticeHandover = Outputs["getForPractice"];
export type LocumHandover = Outputs["get"];

/** What the badge of an access says: closed while the licence of a student does not stand. */
export const accessState = ({
	access,
	licenceEnded,
}: Pick<PracticeHandover | LocumHandover, "access" | "licenceEnded">) =>
	licenceEnded ? "closed" : access?.open ? "open" : "planned";

/** Refusals only a handover meets; the others have their sentence with the rest of the space. */
const KNOWN_ERRORS = [
	"CONSENT_REQUIRED",
	"NO_WHOLE_DAY",
	"ABSENCE_OVERLAP",
	"ABSENCE_TAKEN",
	"ABSENCE_LIMIT",
	"AGENDA_OFF",
	"ALREADY_MEMBER",
] as const;

export function useHandoverError() {
	const t = useTranslations("LocumHandover.errors");
	const otherwise = useLocumError();
	return (error: unknown): string => {
		const code = KNOWN_ERRORS.find((known) => known === errorCode(error));
		return code ? t(code) : otherwise(error);
	};
}

/** Reads the handover again after a change, whichever side it was made on. */
export function useHandoverRefresh() {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: trpc.locumHandover.pathKey() });
}
