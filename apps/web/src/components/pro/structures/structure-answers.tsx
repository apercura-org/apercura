"use client";

import { Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";

type Structure = inferRouterOutputs<AppRouter>["structures"]["ofPractice"][number];

/** What a practitioner answers the structures that ask to show them, or leaves. */
export function StructureAnswers({
	organizationId,
	structures,
}: {
	organizationId: string;
	structures: Structure[];
}) {
	const t = useTranslations("Structures.answers");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const router = useRouter();
	const trpc = useTRPC();
	const answer = useMutation(trpc.structures.answer.mutationOptions());
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

	const send = (structure: Structure, accept: boolean) => {
		setResult(null);
		answer.mutate(
			{ organizationId, linkId: structure.id, accept },
			{
				onSuccess: () => {
					const done = accept ? "accepted" : structure.status === "accepted" ? "left" : "declined";
					setResult({ tone: "success", text: t(`done.${done}`, { name: structure.name }) });
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};
	const pending = (structure: Structure, accept: boolean) =>
		answer.isPending &&
		answer.variables?.linkId === structure.id &&
		answer.variables.accept === accept;

	return (
		<div className="flex max-w-3xl flex-col gap-4">
			{structures.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{structures.map((structure) => (
						<li
							key={structure.id}
							className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
						>
							<div className="flex flex-col">
								<Link
									href={{ pathname: "/etablissement/[slug]", params: { slug: structure.slug } }}
									className="link inline-flex min-h-11 items-center text-body"
								>
									{structure.name}
								</Link>
								<span className="text-meta text-ink-muted">
									{structure.status === "accepted"
										? t("accepted")
										: t("pending", {
												date: format.dateTime(structure.invitedAt, { dateStyle: "long" }),
											})}
								</span>
							</div>
							<div className="flex flex-wrap gap-3">
								{structure.status === "accepted" ? (
									<Button
										intent="ink"
										aria-label={t("leaveLabel", { name: structure.name })}
										isPending={pending(structure, false)}
										onPress={() => send(structure, false)}
									>
										{t("leave")}
									</Button>
								) : (
									<>
										<Button
											intent="ink"
											aria-label={t("acceptLabel", { name: structure.name })}
											isPending={pending(structure, true)}
											onPress={() => send(structure, true)}
										>
											{t("accept")}
										</Button>
										<Button
											intent="quiet"
											aria-label={t("declineLabel", { name: structure.name })}
											isPending={pending(structure, false)}
											onPress={() => send(structure, false)}
										>
											{t("decline")}
										</Button>
									</>
								)}
							</div>
						</li>
					))}
				</ul>
			)}
			<ActionStatus result={result} className="min-h-0" />
		</div>
	);
}
