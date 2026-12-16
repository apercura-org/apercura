"use client";

import { Button } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import { type Result, useLocumError } from "./locum-shared";

/** Whose list it is, and who goes in it. */
export type FavouriteTarget =
	| { organizationId: string; profileId: string }
	| { practiceId: string };

/** Keeps someone in the private list of the side that presses it, or takes them out. */
export function FavouriteButton({
	target,
	name,
	kept,
	onDone,
}: {
	target: FavouriteTarget;
	/** Who it is about: read out, and repeated in the answer. */
	name: string;
	kept: boolean;
	/** The answer, for the status line of the list or page the button is in. */
	onDone: (result: Result) => void;
}) {
	const t = useTranslations("Locum.favourites");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const setLocum = useMutation(trpc.locum.favourites.setLocum.mutationOptions());
	const setPractice = useMutation(trpc.locum.favourites.setPractice.mutationOptions());

	const toggle = () => {
		const answer = {
			onSuccess: () => {
				onDone({ tone: "success", text: t(kept ? "removed" : "kept", { name }) });
				void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
			},
			onError: (error: unknown) => onDone({ tone: "error", text: errorText(error) }),
		};
		if ("practiceId" in target) setPractice.mutate({ ...target, keep: !kept }, answer);
		else setLocum.mutate({ ...target, keep: !kept }, answer);
	};

	return (
		<Button
			intent="quiet"
			aria-label={t(kept ? "removeLabel" : "keepLabel", { name })}
			isPending={setLocum.isPending || setPractice.isPending}
			onPress={toggle}
		>
			{t(kept ? "remove" : "keep")}
		</Button>
	);
}
