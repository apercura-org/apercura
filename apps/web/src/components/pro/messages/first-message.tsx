"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPCClient } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { MessageForm } from "./conversation-parts";
import { useMessagingError } from "./messages-shared";
import { PatientDataNotice } from "./patient-data-notice";

/** The first message to a colleague: it asks, and the conversation's page then says what follows. */
export function FirstMessage({ slug, name }: { slug: string; name: string }) {
	const t = useTranslations("Messaging.first");
	const errorText = useMessagingError();
	const api = useTRPCClient().messaging;
	const router = useRouter();
	const [result, setResult] = useState<Result>(null);
	return (
		<div className="flex max-w-3xl flex-col gap-4">
			<p className="max-w-[65ch] text-body text-ink">{t("explains", { name })}</p>
			<PatientDataNotice />
			<MessageForm
				onResult={setResult}
				errorText={errorText}
				limit={t("limit")}
				refresh={() => undefined}
				send={async (text) => {
					const { conversationId } = await api.start.mutate({ slug, text });
					router.push({ pathname: "/pro/messagerie/[id]", params: { id: conversationId } });
				}}
			/>
			<ActionStatus result={result} />
		</div>
	);
}
