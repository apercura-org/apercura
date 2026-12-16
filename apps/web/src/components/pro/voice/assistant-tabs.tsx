"use client";

import { Tab, TabList, TabPanel, Tabs } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { AccessNote } from "../agenda/agenda-shared";
import { AssistantCalls } from "./assistant-calls";
import { AssistantMessages } from "./assistant-messages";
import { AssistantSettings } from "./assistant-settings";
import { AssistantSimulator } from "./assistant-simulator";

/** The messages and the calls for the whole team; the settings and the trial for the owner. */
export function AssistantTabs({
	organizationId,
	isOwner,
}: {
	organizationId: string;
	isOwner: boolean;
}) {
	const t = useTranslations("VoiceAssistant.page");
	return (
		<Tabs>
			<TabList aria-label={t("tabs.label")}>
				<Tab id="messages">{t("tabs.messages")}</Tab>
				<Tab id="calls">{t("tabs.calls")}</Tab>
				{isOwner ? <Tab id="settings">{t("tabs.settings")}</Tab> : null}
				{isOwner ? <Tab id="trial">{t("tabs.trial")}</Tab> : null}
			</TabList>
			<TabPanel id="messages" className="flex flex-col gap-6 pt-6">
				<AssistantMessages organizationId={organizationId} />
				<AccessNote isOwner={isOwner} />
			</TabPanel>
			<TabPanel id="calls" className="flex flex-col gap-6 pt-6">
				<AssistantCalls organizationId={organizationId} />
				<AccessNote isOwner={isOwner} />
			</TabPanel>
			{isOwner ? (
				<TabPanel id="settings" className="pt-6">
					<AssistantSettings organizationId={organizationId} />
				</TabPanel>
			) : null}
			{isOwner ? (
				<TabPanel id="trial" className="pt-6">
					<AssistantSimulator organizationId={organizationId} />
				</TabPanel>
			) : null}
		</Tabs>
	);
}
