"use client";

import { Button } from "@apercura/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { useMessagingError } from "./messages-shared";

/**
 * Opens the conversation of two people whose contact about an opening is accepted. Nothing is
 * printed when the reader is not one of the two, or either may not write: the server says.
 */
export function WriteFromAnswer({
	openingId,
	answerId,
	name,
	note,
}: {
	openingId: string;
	answerId: string;
	/** The other side, read out; none when the opening leaves its name out. */
	name: string | null;
	/** Said under the button. */
	note?: string;
}) {
	const t = useTranslations("Messaging.opening");
	const errorText = useMessagingError();
	const trpc = useTRPC();
	const router = useRouter();
	const contacts = useQuery(trpc.messaging.openingContacts.queryOptions({ openingId }));
	const open = useMutation(
		trpc.messaging.openFromAnswer.mutationOptions({
			onSuccess: ({ conversationId }) =>
				router.push({ pathname: "/pro/messagerie/[id]", params: { id: conversationId } }),
		}),
	);
	if (!contacts.data?.includes(answerId)) return null;
	return (
		<div className="flex flex-col items-start gap-1">
			<Button
				intent="ink"
				aria-label={name ? t("writeTo", { name }) : undefined}
				isPending={open.isPending}
				onPress={() => open.mutate({ answerId })}
			>
				{t("write")}
			</Button>
			{note ? <p className="text-meta text-ink-muted">{note}</p> : null}
			{open.isError ? (
				<p role="alert" className="text-meta text-ink">
					{errorText(open.error)}
				</p>
			) : null}
		</div>
	);
}
