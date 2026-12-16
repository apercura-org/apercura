"use client";

import { Notice } from "@apercura/ui";
import { useTranslations } from "next-intl";

/** Next to every field: what never goes in it, and where health data goes instead. */
export function PatientDataNotice() {
	const t = useTranslations("Locum.messages");
	const tMessaging = useTranslations("Messaging.conversation");
	return (
		<Notice role="none" title={t("noPatientData")}>
			{tMessaging("secureMessaging")}
		</Notice>
	);
}
