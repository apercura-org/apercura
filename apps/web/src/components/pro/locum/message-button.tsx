"use client";

import { Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { useLocumError } from "./locum-shared";

/** Opens the conversation with the other side of an application, a proposal or a replacement. */
export function MessageButton({
	link,
	id,
	name,
}: {
	link: "application" | "proposal" | "engagement";
	id: string;
	/** The other side, read out. */
	name: string;
}) {
	const t = useTranslations("Locum.messages");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const router = useRouter();
	const open = useMutation(
		trpc.locum.messages.open.mutationOptions({
			onSuccess: (conversation) =>
				router.push({
					pathname: "/pro/remplacements/messages/[id]",
					params: { id: conversation.id },
				}),
		}),
	);
	return (
		<>
			<Button
				intent="quiet"
				aria-label={t("writeTo", { name })}
				isPending={open.isPending}
				onPress={() => open.mutate({ link, id })}
			>
				{t("write")}
			</Button>
			{open.isError ? (
				<p role="alert" className="text-meta text-ink">
					{errorText(open.error)}
				</p>
			) : null}
		</>
	);
}
