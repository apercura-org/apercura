"use client";

import { Tab, TabList, TabPanel, Tabs } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { MyConversations, useMyConversations } from "./conversations";
import { FavouritePractices } from "./favourites";
import { ForYou } from "./for-you";
import { MissionSearch } from "./mission-search";
import { MyApplications } from "./my-applications";
import { MyEngagements } from "./my-engagements";
import { MyProposals } from "./my-proposals";
import type { Town } from "./town-field";

/** The locum's side: the missions to answer, what they were asked, what became of it. */
export function LocumTabs({
	labels,
	base,
	radiusKm,
	active,
	unlisted,
}: {
	labels: LocumLabels;
	base: Town | null;
	radiusKm: number;
	/** A switched-off profile is offered nothing, but keeps its applications and replacements. */
	active: boolean;
	/** They could let practices find them, and do not. */
	unlisted: boolean;
}) {
	const t = useTranslations("Locum.hub");
	const { unread } = useMyConversations();
	return (
		<Tabs>
			<TabList aria-label={t("tabsLabel")}>
				{active ? <Tab id="for-you">{t("tabs.forYou")}</Tab> : null}
				{active ? <Tab id="missions">{t("tabs.missions")}</Tab> : null}
				<Tab id="proposals">{t("tabs.proposals")}</Tab>
				<Tab id="applications">{t("tabs.applications")}</Tab>
				<Tab id="engagements">{t("tabs.engagements")}</Tab>
				<Tab id="messages">{t("tabs.messages", { count: unread })}</Tab>
			</TabList>
			{active ? (
				<TabPanel id="for-you" className="pt-6">
					<ForYou labels={labels} hasTown={base !== null} />
				</TabPanel>
			) : null}
			{active ? (
				<TabPanel id="missions" className="pt-6">
					<MissionSearch labels={labels} base={base} radiusKm={radiusKm} />
				</TabPanel>
			) : null}
			<TabPanel id="proposals" className="pt-6">
				<MyProposals labels={labels} unlisted={unlisted} />
			</TabPanel>
			<TabPanel id="applications" className="pt-6">
				<MyApplications labels={labels} />
			</TabPanel>
			<TabPanel id="engagements" className="flex flex-col gap-10 pt-6">
				<MyEngagements labels={labels} />
				<FavouritePractices labels={labels} />
			</TabPanel>
			<TabPanel id="messages" className="pt-6">
				<MyConversations />
			</TabPanel>
		</Tabs>
	);
}
