"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Button, Checkbox, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, sectionHeading } from "../agenda/agenda-shared";

/** What callers left for the practice. Handled ones are put away, then erased after 30 days. */
export function AssistantMessages({ organizationId }: { organizationId: string }) {
	const t = useTranslations("VoiceAssistant.page.messages");
	const tPage = useTranslations("VoiceAssistant.page");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const heading = useRef<HTMLHeadingElement>(null);
	const [handled, setHandled] = useState(false);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const query = useQuery(trpc.voice.messages.queryOptions({ organizationId, handled }));
	const mark = useMutation(trpc.voice.setMessageHandled.mutationOptions());

	const setDone = (messageId: string, done: boolean) => {
		setResult(null);
		mark.mutate(
			{ organizationId, messageId, handled: done },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t(done ? "handledNow" : "reopened") });
					// The message leaves this list, with the button that had the focus.
					heading.current?.focus();
					void queryClient.invalidateQueries({ queryKey: trpc.voice.messages.pathKey() });
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};

	return (
		<section aria-labelledby="assistant-messages" className="flex flex-col gap-4">
			<h2 id="assistant-messages" ref={heading} tabIndex={-1} className={sectionHeading}>
				{t("heading")}
			</h2>
			<Checkbox isSelected={handled} onChange={setHandled}>
				{t("showHandled")}
			</Checkbox>
			{query.isPending ? (
				<SkeletonText lines={4} label={t("heading")} />
			) : query.isError ? (
				<Notice tone="error">{t("loadFailed")}</Notice>
			) : query.data.length === 0 ? (
				<p className="text-body text-ink">{t(handled ? "noneHandled" : "none")}</p>
			) : (
				<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
					{query.data.map((message) => (
						<li key={message.id} className="flex flex-col gap-2 py-5">
							<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
								<h3 className="text-body font-semibold text-ink">{message.name}</h3>
								<Badge tone="ink">{t(`kind.${message.kind}`)}</Badge>
								<span className="text-meta text-ink-muted tabular">
									{format.dateTime(message.createdAt, { dateStyle: "long", timeStyle: "short" })}
								</span>
							</div>
							<p className="max-w-[65ch] whitespace-pre-line break-words text-body text-ink">
								{message.text}
							</p>
							{message.address ? (
								<p className="text-body text-ink">{t("address", { address: message.address })}</p>
							) : null}
							<div className="flex flex-wrap items-center gap-x-6 gap-y-2">
								{message.phone ? (
									<a
										href={`tel:${message.phone}`}
										className="link inline-flex min-h-11 items-center tabular"
									>
										{t("callBack", { phone: formatPhoneFr(message.phone) })}
									</a>
								) : (
									<span className="text-meta text-ink-muted">{tCommon("noPhone")}</span>
								)}
								<Button
									intent="ink"
									aria-label={t(handled ? "reopenNamed" : "handleNamed", { name: message.name })}
									isPending={mark.isPending && mark.variables?.messageId === message.id}
									pendingLabel={tPage("pending")}
									onPress={() => setDone(message.id, !handled)}
								>
									{t(handled ? "reopen" : "handle")}
								</Button>
							</div>
						</li>
					))}
				</ul>
			)}
			<ActionStatus result={result} className="max-w-3xl" />
		</section>
	);
}
