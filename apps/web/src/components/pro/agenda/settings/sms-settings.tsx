"use client";

import {
	Button,
	FieldList,
	FieldRow,
	Form,
	Notice,
	Radio,
	RadioGroup,
	SkeletonText,
	Switch,
	TextField,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode } from "../agenda-shared";
import { int } from "./settings-shared";

type Settings = inferRouterOutputs<AppRouter>["sms"]["settings"];

/**
 * Reminders of appointments by text message, for every place of the practice: on or off, how long
 * before, how many a month, then this month's count and a message as a patient receives it.
 */
export function SmsSettings({ organizationId }: { organizationId: string }) {
	const t = useTranslations("Sms.settings");
	const tCommon = useTranslations("Agenda.common");
	const locale = useLocale();
	const trpc = useTRPC();
	const settings = useQuery(trpc.sms.settings.queryOptions({ organizationId, locale }));

	if (settings.isPending) return <SkeletonText lines={4} label={t("heading")} />;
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
	return (
		<div className="flex flex-col gap-6">
			<SettingsForm organizationId={organizationId} settings={settings.data} />
			<MonthCount settings={settings.data} />
			<figure className="flex max-w-[65ch] flex-col gap-2">
				<figcaption className="type-caption text-ink">{t("example")}</figcaption>
				<blockquote className="text-body text-ink [overflow-wrap:anywhere]">
					{settings.data.example}
				</blockquote>
			</figure>
		</div>
	);
}

function SettingsForm({
	organizationId,
	settings,
}: {
	organizationId: string;
	settings: Settings;
}) {
	const t = useTranslations("Sms.settings");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const update = useMutation(trpc.sms.update.mutationOptions());
	const [enabled, setEnabled] = useState(settings.enabled);
	const [delay, setDelay] = useState(String(settings.delayHours));
	const [cap, setCap] = useState(String(settings.monthlyCap));
	const [submitted, setSubmitted] = useState(0);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const capField = useRef<HTMLInputElement>(null);
	const capValue = int(cap);
	const capInvalid = !(capValue >= 1 && capValue <= settings.maxMonthlyCap);

	// A refused form puts the reader on the field it is about, every time it is sent.
	useEffect(() => {
		if (submitted > 0) capField.current?.focus();
	}, [submitted]);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		if (capInvalid) {
			setSubmitted((count) => count + 1);
			return;
		}
		update.mutate(
			{
				organizationId,
				enabled,
				delayHours: delay === "48" ? 48 : 24,
				monthlyCap: capValue,
			},
			{
				onSuccess: () => {
					setSubmitted(0);
					setResult({ tone: "success", text: t("saved") });
					void queryClient.invalidateQueries({ queryKey: trpc.sms.pathKey() });
				},
				onError: (error) =>
					setResult({
						tone: "error",
						text: errorCode(error) === "SMS_NOT_INCLUDED" ? t("notIncluded") : tCommon("failed"),
					}),
			},
		);
	};

	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
			{settings.allowed ? null : <Notice tone="info">{t("notIncluded")}</Notice>}
			<div className="flex flex-col gap-1">
				<Switch
					isSelected={enabled}
					onChange={setEnabled}
					// What is on can always be turned off.
					isDisabled={!settings.allowed && !enabled}
				>
					{t("enabled")}
				</Switch>
				<p className="max-w-[65ch] ps-15 text-meta text-ink-muted">{t("enabledHint")}</p>
			</div>
			<RadioGroup label={t("delay")} description={t("delayHint")} value={delay} onChange={setDelay}>
				<Radio value="24">{t("delay24")}</Radio>
				<Radio value="48">{t("delay48")}</Radio>
			</RadioGroup>
			<TextField
				ref={capField}
				label={t("cap")}
				description={t("capHint")}
				value={cap}
				onChange={setCap}
				inputMode="numeric"
				maxLength={6}
				isInvalid={submitted > 0 && capInvalid}
				errorMessage={t("capInvalid", { max: format.number(settings.maxMonthlyCap) })}
				className="sm:max-w-sm"
			/>
			<div>
				<Button type="submit" intent="ink" isPending={update.isPending}>
					{t("save")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</Form>
	);
}

/** What was sent this month, against the cap that is saved. */
function MonthCount({ settings }: { settings: Settings }) {
	const t = useTranslations("Sms.settings");
	const format = useFormatter();
	const { month } = settings;
	return (
		<div className="flex flex-col gap-3">
			<h3 className="type-subtitle text-ink">{t("month")}</h3>
			<FieldList>
				<FieldRow label={t("sent")} value={format.number(month.sent)} emptyLabel="0" />
				<FieldRow
					label={t("segments")}
					value={t("segmentsOf", {
						count: format.number(month.segments),
						cap: format.number(settings.monthlyCap),
					})}
					emptyLabel="0"
				/>
				<FieldRow
					label={t("undelivered")}
					value={format.number(month.undelivered)}
					emptyLabel="0"
				/>
			</FieldList>
			{month.capped > 0 ? (
				<Notice tone="info">{t("capped", { count: format.number(month.capped) })}</Notice>
			) : null}
		</div>
	);
}
