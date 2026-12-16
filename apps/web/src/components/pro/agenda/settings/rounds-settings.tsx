"use client";

import { Button, Form, Notice, Radio, RadioGroup, SkeletonText } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda-shared";
import type { CalendarEditorProps } from "./settings-shared";

type Settings = inferRouterOutputs<AppRouter>["homeRounds"]["settings"];

/** How a place counts the travel around its home visits (FEATURE_HOME_ROUNDS). */
export function RoundsSettings(props: CalendarEditorProps) {
	const t = useTranslations("HomeRounds.settings");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const settings = useQuery(
		trpc.homeRounds.settings.queryOptions({
			organizationId: props.organizationId,
			calendarId: props.calendar.id,
		}),
	);
	if (settings.isPending) return <SkeletonText lines={3} label={t("heading")} />;
	if (settings.isError) {
		return (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void settings.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	return <RoundsForm {...props} settings={settings.data} />;
}

function RoundsForm({
	organizationId,
	calendar,
	onChanged,
	settings,
}: CalendarEditorProps & { settings: Settings }) {
	const t = useTranslations("HomeRounds.settings");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [travelMode, setTravelMode] = useState(settings.travelMode);
	const [pace, setPace] = useState(settings.pace);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const save = useMutation(trpc.homeRounds.saveSettings.mutationOptions());

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		save.mutate(
			{ organizationId, calendarId: calendar.id, travelMode, pace },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("saved") });
					void queryClient.invalidateQueries({ queryKey: trpc.homeRounds.pathKey() });
					void onChanged();
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};

	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
			<RadioGroup
				label={t("mode")}
				description={t("modeDistanceHint")}
				value={travelMode}
				onChange={(value) => setTravelMode(value === "distance" ? "distance" : "fixed")}
			>
				<Radio value="fixed">{t("modeFixed")}</Radio>
				<Radio value="distance">{t("modeDistance")}</Radio>
			</RadioGroup>
			<RadioGroup
				label={t("pace")}
				value={pace}
				onChange={(value) => setPace(value === "country" ? "country" : "town")}
			>
				<Radio value="town">{t("paceTown")}</Radio>
				<Radio value="country">{t("paceCountry")}</Radio>
			</RadioGroup>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("kept")}</p>
			<div>
				<Button type="submit" intent="ink" isPending={save.isPending}>
					{t("save")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</Form>
	);
}
