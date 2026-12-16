"use client";

import { Notice, SkeletonText, Switch } from "@apercura/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import type { CalendarEditorProps } from "../agenda/settings/settings-shared";

/** Which appointment types are held by video: one switch each, applied at once. */
export function VideoTypes({ organizationId, calendar, onChanged }: CalendarEditorProps) {
	const t = useTranslations("Teleconsultation.settings");
	const trpc = useTRPC();
	const video = useQuery(
		trpc.teleconsultation.types.queryOptions({ organizationId, calendarId: calendar.id }),
	);
	const save = useMutation(trpc.teleconsultation.setType.mutationOptions());
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	// A home visit brings the practitioner to the patient: never by video.
	const types = calendar.types.filter((type) => type.location !== "home");

	if (video.isPending) return <SkeletonText lines={2} label={t("heading")} />;
	if (video.isError) return <Notice tone="error">{t("failed")}</Notice>;
	if (types.length === 0) return <p className="text-body text-ink">{t("empty")}</p>;

	const change = (typeId: string, name: string, on: boolean) => {
		setResult(null);
		save.mutate(
			{ organizationId, typeId, video: on },
			{
				onSuccess: async () => {
					await Promise.all([video.refetch(), onChanged()]);
					setResult({ tone: "success", text: t(on ? "savedVideo" : "savedPlace", { name }) });
				},
				onError: () => setResult({ tone: "error", text: t("failed") }),
			},
		);
	};

	return (
		<div className="flex flex-col gap-3">
			<ul className="flex flex-col gap-1">
				{types.map((type) => (
					<li key={type.id}>
						<Switch
							isSelected={video.data.includes(type.id)}
							isDisabled={save.isPending}
							onChange={(on) => change(type.id, type.name, on)}
						>
							{type.name}
						</Switch>
					</li>
				))}
			</ul>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("booked")}</p>
			<ActionStatus result={result} />
		</div>
	);
}
