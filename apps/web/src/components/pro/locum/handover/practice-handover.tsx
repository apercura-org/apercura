"use client";

import { Notice } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageSection } from "~/components/page-frame";
import { useTRPC } from "~/trpc/client";
import { AgendaAccess } from "./agenda-access";
import { BookedAppointments } from "./booked-appointments";
import type { PracticeHandover as Handover } from "./handover-shared";
import { PublicPage } from "./public-page";
import { SheetForm } from "./sheet-form";
import { SheetRead } from "./sheet-read";

/** What the practice hands over: its page, its agenda, the appointments taken and its notes. */
export function PracticeHandover({
	initial,
	organizationId,
	canEngage,
}: {
	initial: Handover;
	organizationId: string;
	canEngage: boolean;
}) {
	const t = useTranslations("LocumHandover");
	const trpc = useTRPC();
	const { data: handover } = useQuery({
		...trpc.locumHandover.getForPractice.queryOptions({
			organizationId,
			engagementId: initial.id,
		}),
		initialData: initial,
	});
	if (handover.status === "cancelled") {
		return <p className="max-w-[65ch] text-body text-ink">{t("over.cancelled")}</p>;
	}
	const confirmed = handover.status === "confirmed";
	return (
		<>
			{confirmed ? null : (
				<Notice tone="info" role="none">
					{t("over.practice")}
				</Notice>
			)}
			<PublicPage handover={handover} organizationId={organizationId} canEngage={canEngage} />
			<AgendaAccess handover={handover} organizationId={organizationId} canEngage={canEngage} />
			{confirmed && handover.agenda ? (
				<BookedAppointments organizationId={organizationId} engagementId={handover.id} />
			) : null}
			{confirmed ? (
				<SheetForm handover={handover} organizationId={organizationId} />
			) : handover.sheet ? (
				<PageSection id="handover-sheet" title={t("sheet.heading")} intro={t("sheet.closed")}>
					<SheetRead sheet={handover.sheet} />
				</PageSection>
			) : null}
		</>
	);
}
