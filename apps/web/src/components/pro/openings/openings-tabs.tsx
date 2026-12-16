"use client";

import { Tab, TabList, TabPanel, Tabs } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { LocumLabels } from "~/lib/locum-labels";
import { MyAnswers } from "./my-answers";
import { OpeningSearch, type ProfessionOption } from "./opening-search";
import { PracticeOpenings } from "./practice-openings";

/** What other practices look for, the person's answers, and their own practice's openings. */
export function OpeningsTabs({
	labels,
	professions,
	professionCode,
	organizationId,
}: {
	labels: LocumLabels;
	professions: readonly ProfessionOption[];
	/** The reader's profession; null when their own page does not let them answer. */
	professionCode: string | null;
	/** Null when they act for no practice that may publish. */
	organizationId: string | null;
}) {
	const t = useTranslations("Openings.hub");
	return (
		<Tabs>
			<TabList aria-label={t("tabsLabel")}>
				{professionCode ? <Tab id="search">{t("tabs.search")}</Tab> : null}
				{professionCode ? <Tab id="answers">{t("tabs.answers")}</Tab> : null}
				{organizationId ? <Tab id="practice">{t("tabs.practice")}</Tab> : null}
			</TabList>
			{professionCode ? (
				<TabPanel id="search" className="pt-6">
					<OpeningSearch
						labels={labels}
						professions={professions}
						professionCode={professionCode}
					/>
				</TabPanel>
			) : null}
			{professionCode ? (
				<TabPanel id="answers" className="pt-6">
					<MyAnswers labels={labels} />
				</TabPanel>
			) : null}
			{organizationId ? (
				<TabPanel id="practice" className="pt-6">
					<PracticeOpenings organizationId={organizationId} labels={labels} />
				</TabPanel>
			) : null}
		</Tabs>
	);
}
