"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";

/** Above the practice's agenda: how many conversations hold something nobody has read. */
export function UnreadMessages({ organizationId }: { organizationId: string }) {
	const t = useTranslations("PatientMessages.agenda");
	const trpc = useTRPC();
	const { data } = useQuery(trpc.agenda.messages.unread.queryOptions({ organizationId }));
	if (!data || data.threads === 0) return null;
	return (
		<p>
			<Link
				href={PRO_ROUTES.patientMessages}
				className="link inline-flex min-h-11 items-center text-body font-semibold"
			>
				{t("unreadThreads", { count: data.threads })}
			</Link>
		</p>
	);
}
