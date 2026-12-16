"use client";

import { Switch } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { useMessagingError } from "./messages-shared";

/** Whether colleagues find the person and may send a first message. Saved as it is switched. */
export function MessageSetting({ initial }: { initial: { acceptsRequests: boolean } }) {
	const t = useTranslations("Messaging.setting");
	const errorText = useMessagingError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const queryKey = trpc.messaging.settings.queryKey();
	const { data: settings } = useQuery({
		...trpc.messaging.settings.queryOptions(),
		initialData: initial,
	});
	const [result, setResult] = useState<Result>(null);
	const save = useMutation(
		trpc.messaging.saveSettings.mutationOptions({
			// The switch moves at once; the server's answer puts it back when it refused.
			onMutate: (choice) => queryClient.setQueryData(queryKey, choice),
			onSuccess: (_, { acceptsRequests }) =>
				setResult({ tone: "success", text: t(acceptsRequests ? "on" : "off") }),
			onError: (error) => setResult({ tone: "error", text: errorText(error) }),
			onSettled: () => queryClient.invalidateQueries({ queryKey }),
		}),
	);
	return (
		<section aria-labelledby="message-setting" className="flex max-w-3xl flex-col gap-2">
			<h2 id="message-setting" className="type-title text-ink">
				{t("heading")}
			</h2>
			<Switch
				isSelected={settings.acceptsRequests}
				onChange={(acceptsRequests) => save.mutate({ acceptsRequests })}
			>
				{t("label")}
			</Switch>
			<p className="max-w-[65ch] ps-12 text-meta text-ink-muted">{t("hint")}</p>
			<ActionStatus result={result} />
		</section>
	);
}
