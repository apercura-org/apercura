"use client";

import { Badge } from "@apercura/ui";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { PageSection } from "~/components/page-frame";
import { Link } from "~/i18n/navigation";
import type { AppRouter } from "~/trpc/routers/_app";
import { useWindowText } from "./window-text";

type Temporary = inferRouterOutputs<AppRouter>["team"]["list"]["temporary"][number];

/** The locums who read the agenda for a while: not members, each closed from its replacement. */
export function TemporaryAccesses({ accesses }: { accesses: readonly Temporary[] }) {
	const t = useTranslations("LocumHandover.team");
	if (accesses.length === 0) return null;
	return (
		<PageSection id="team-temporary" title={t("heading")} intro={t("lead")}>
			<ul className="flex flex-col gap-4">
				{accesses.map((access) => (
					<Row key={access.engagementId} access={access} />
				))}
			</ul>
		</PageSection>
	);
}

function Row({ access }: { access: Temporary }) {
	const t = useTranslations("LocumHandover.team");
	const windowText = useWindowText(access.timeZone);
	return (
		<li className="flex flex-col gap-1">
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<span className="text-body font-semibold text-ink">{access.locumName}</span>
				<Badge tone={access.open ? "stamp" : "ink"}>{t(access.open ? "open" : "planned")}</Badge>
			</span>
			<span className="text-body text-ink">{t("window", windowText(access))}</span>
			<Link
				href={{
					pathname: "/pro/remplacements/engagements/[id]/passation",
					params: { id: access.engagementId },
				}}
				className="link inline-flex min-h-11 items-center self-start"
			>
				{t("manage", { name: access.locumName })}
			</Link>
		</li>
	);
}
