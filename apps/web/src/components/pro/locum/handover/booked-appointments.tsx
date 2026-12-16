"use client";

import { Button, Notice, SkeletonText } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { PageSection } from "~/components/page-frame";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { useLocumText } from "../locum-shared";

/**
 * The appointments taken before the replacement was agreed, by day. They name nobody: the agenda
 * does, where the practice keeps or cancels each one.
 */
export function BookedAppointments({
	organizationId,
	engagementId,
}: {
	organizationId: string;
	engagementId: string;
}) {
	const t = useTranslations("LocumHandover.appointments");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const text = useLocumText({});
	const trpc = useTRPC();
	const query = useQuery(
		trpc.locumHandover.appointments.queryOptions({ organizationId, engagementId }),
	);
	const appointments = query.data ?? [];
	const days = [...new Set(appointments.map((item) => item.day))];

	return (
		<PageSection id="handover-appointments" title={t("heading")} intro={t("lead")}>
			{query.isPending ? (
				<SkeletonText lines={3} label={t("heading")} />
			) : query.isError ? (
				<Notice tone="error">
					{tCommon("loadFailed")}{" "}
					<Button intent="quiet" onPress={() => void query.refetch()}>
						{tCommon("retry")}
					</Button>
				</Notice>
			) : days.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{days.map((day) => {
						const items = appointments.filter((item) => item.day === day);
						return (
							<li key={day} className="flex flex-col gap-1">
								<h3 className="type-subtitle text-ink first-letter:uppercase">{text.day(day)}</h3>
								<ul className="flex flex-col gap-1 text-body text-ink">
									{items.map((item) => (
										<li key={item.id}>
											<span className="tabular font-semibold">
												{format.dateTime(item.startsAt, {
													timeZone: item.timeZone,
													hour: "2-digit",
													minute: "2-digit",
												})}
											</span>{" "}
											{[item.typeName, tCommon(`status.${item.status}`)]
												.filter(Boolean)
												.join(" · ")}
										</li>
									))}
								</ul>
								<p>
									<Link
										href={{
											pathname: PRO_ROUTES.agenda,
											query: { jour: day, calendrier: items[0]?.calendarId },
										}}
										className="link inline-flex min-h-11 items-center"
									>
										{t("open", { day: text.day(day) })}
									</Link>
								</p>
							</li>
						);
					})}
				</ul>
			)}
		</PageSection>
	);
}
