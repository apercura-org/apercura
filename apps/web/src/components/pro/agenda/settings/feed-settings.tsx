"use client";

import { Button, Switch, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda-shared";
import type { CalendarEditorProps } from "./settings-shared";

export function FeedSettings({ organizationId, calendar, onChanged }: CalendarEditorProps) {
	const t = useTranslations("Agenda.settings.feed");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const rotate = useMutation(trpc.calendar.rotateFeed.mutationOptions());
	const revoke = useMutation(trpc.calendar.revokeFeed.mutationOptions());
	const update = useMutation(trpc.calendar.update.mutationOptions());
	const [url, setUrl] = useState<string | null>(null);
	const [fullNames, setFullNames] = useState(calendar.icsFullNames);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const failed = () => setResult({ tone: "error", text: tCommon("failed") });

	return (
		<div className="flex flex-col gap-4">
			<p className="text-body text-ink">
				{calendar.feed.active && calendar.feed.createdAt
					? t("on", {
							date: format.dateTime(new Date(calendar.feed.createdAt), { dateStyle: "long" }),
						})
					: t("off")}
			</p>
			{url ? (
				<TextField
					label={t("url")}
					description={t("urlHint")}
					value={url}
					isReadOnly
					onFocus={(event) => (event.target as HTMLInputElement).select()}
				/>
			) : null}
			<div className="flex flex-wrap gap-3">
				<Button
					intent="ink"
					isPending={rotate.isPending}
					onPress={() => {
						setResult(null);
						rotate.mutate(
							{ organizationId, calendarId: calendar.id },
							{
								onSuccess: (data) => {
									setUrl(data.url);
									void onChanged();
								},
								onError: failed,
							},
						);
					}}
				>
					{calendar.feed.active ? t("rotate") : t("create")}
				</Button>
				{calendar.feed.active ? (
					<Button
						intent="ink"
						isPending={revoke.isPending}
						onPress={() => {
							setResult(null);
							revoke.mutate(
								{ organizationId, calendarId: calendar.id },
								{
									onSuccess: () => {
										setUrl(null);
										setResult({ tone: "success", text: t("revoked") });
										void onChanged();
									},
									onError: failed,
								},
							);
						}}
					>
						{t("revoke")}
					</Button>
				) : null}
			</div>
			<ActionStatus result={result} />
			<div className="flex flex-col gap-1">
				<Switch
					isSelected={fullNames}
					onChange={(value) => {
						setFullNames(value);
						update.mutate(
							{ organizationId, calendarId: calendar.id, settings: { icsFullNames: value } },
							{
								onSuccess: () => {
									setResult({ tone: "success", text: t("saved") });
									void onChanged();
								},
								onError: () => {
									setFullNames(!value);
									failed();
								},
							},
						);
					}}
				>
					{t("fullNames")}
				</Switch>
				<p className="ps-15 text-meta text-ink-muted">{t("fullNamesHint")}</p>
			</div>
		</div>
	);
}
