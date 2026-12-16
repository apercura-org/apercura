"use client";

import { Tab, TabList, TabPanel, Tabs } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { MissionSearch } from "./mission-search";
import { MyApplications } from "./my-applications";
import { MyEngagements } from "./my-engagements";
import type { Town } from "./town-field";

/** The locum's side: the missions to answer, their applications, their replacements. */
export function LocumTabs({
	labels,
	base,
	radiusKm,
	active,
}: {
	labels: LocumLabels;
	base: Town | null;
	radiusKm: number;
	/** A switched-off profile is offered nothing, but keeps its applications and replacements. */
	active: boolean;
}) {
	const t = useTranslations("Locum.hub");
	return (
		<Tabs>
			<TabList aria-label={t("tabsLabel")}>
				{active ? <Tab id="missions">{t("tabs.missions")}</Tab> : null}
				<Tab id="applications">{t("tabs.applications")}</Tab>
				<Tab id="engagements">{t("tabs.engagements")}</Tab>
			</TabList>
			{active ? (
				<TabPanel id="missions" className="pt-6">
					<MissionSearch labels={labels} base={base} radiusKm={radiusKm} />
				</TabPanel>
			) : null}
			<TabPanel id="applications" className="pt-6">
				<MyApplications labels={labels} />
			</TabPanel>
			<TabPanel id="engagements" className="pt-6">
				<MyEngagements labels={labels} />
			</TabPanel>
		</Tabs>
	);
}
