"use client";

import { buttonClass } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { CALL_POLL_MS } from "~/components/teleconsultation/poll";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { useTRPC } from "~/trpc/client";
import { useAgendaFormat } from "../agenda/agenda-shared";

/**
 * An appointment held by video, in the agenda: whether the patient waits, and the way in. A plain
 * link, loaded as a new document: the camera is allowed on the call's page alone.
 */
export function VideoCallEntry({
	organizationId,
	appointmentId,
}: {
	organizationId: string;
	appointmentId: string;
}) {
	const t = useTranslations("Teleconsultation.entry");
	const locale = useLocale() as Locale;
	const trpc = useTRPC();
	const query = useQuery({
		...trpc.teleconsultation.state.queryOptions({ organizationId, appointmentId }),
		refetchInterval: CALL_POLL_MS,
	});
	const call = query.data;
	const when = useAgendaFormat(call?.timeZone ?? "UTC");
	const text = query.isError
		? t("failed")
		: !call
			? t("loading")
			: call.state === "early"
				? t("early", { time: when.dateTime(call.opensAt) })
				: call.state === "closed"
					? t("closed")
					: call.endedAt
						? t("ended")
						: call.patientWaiting && !call.admitted
							? t("waiting")
							: call.admitted
								? t("started")
								: t("notWaiting");
	return (
		<section aria-label={t("label")} className="flex flex-col gap-3">
			<p role="status" className="text-body font-semibold text-ink">
				{text}
			</p>
			{call?.state === "open" ? (
				call.mayJoin ? (
					<div>
						<a
							href={getPathname({
								href: {
									pathname: "/pro/agenda/teleconsultation/[id]",
									params: { id: appointmentId },
								},
								locale,
							})}
							className={buttonClass("stamp")}
						>
							{t("open")}
						</a>
					</div>
				) : (
					<p className="text-meta text-ink">{t("assistant")}</p>
				)
			) : null}
		</section>
	);
}
