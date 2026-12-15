"use client";

import { Badge, Button, Notice, Switch } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { type PushState, pushState, turnPushOff, turnPushOn } from "~/lib/push-client";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { SecuritySection } from "./security/security-section";

type Settings = inferRouterOutputs<AppRouter>["notifications"]["settings"];

/** The channels of each topic, then this device and the others. */
export function NotificationSettings({ id }: { id: string }) {
	const t = useTranslations("Notifications.list");
	const trpc = useTRPC();
	const settings = useQuery(trpc.notifications.settings.queryOptions());
	if (settings.isError) return <Notice tone="error" title={t("loadFailed")} />;
	if (!settings.data) {
		return (
			<p role="status" className="text-body text-ink-muted">
				{t("loading")}
			</p>
		);
	}
	return (
		<>
			<Channels id={id} settings={settings.data} />
			{settings.data.pushKey ? (
				<Devices devices={settings.data.devices} pushKey={settings.data.pushKey} />
			) : null}
		</>
	);
}

function Channels({ id, settings }: { id: string; settings: Settings }) {
	const t = useTranslations("Notifications.settings");
	const topics = useTranslations("Notifications.topics");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const queryKey = trpc.notifications.settings.queryKey();
	const save = useMutation(
		trpc.notifications.setPreference.mutationOptions({
			// The switch moves at once; the server's answer puts it back when it refused.
			onMutate: (choice) => {
				queryClient.setQueryData(queryKey, (current) =>
					current
						? {
								...current,
								preferences: current.preferences.map((item) =>
									item.topic === choice.topic ? choice : item,
								),
							}
						: current,
				);
			},
			onError: () => queryClient.invalidateQueries({ queryKey }),
		}),
	);
	return (
		<SecuritySection id={id} title={t("heading")} lead={t("lead")}>
			{save.isError ? <Notice tone="error" title={t("failed")} /> : null}
			{settings.preferences.map((item) => (
				<fieldset key={item.topic} className="flex min-w-0 flex-col gap-1">
					<legend className="type-subtitle text-ink">{topics(`${item.topic}.name`)}</legend>
					<p className="max-w-[60ch] text-ink-muted text-meta">
						{topics(`${item.topic}.description`)}
					</p>
					<Switch
						isSelected={item.email}
						onChange={(email) => save.mutate({ topic: item.topic, push: item.push, email })}
					>
						{t("email")}
					</Switch>
					{settings.pushKey ? (
						<Switch
							isSelected={item.push}
							onChange={(push) => save.mutate({ topic: item.topic, email: item.email, push })}
						>
							{t("push")}
						</Switch>
					) : null}
				</fieldset>
			))}
			{settings.pushKey ? null : <p className="text-body text-ink">{t("noPush")}</p>}
			<p role="status" className="min-h-6 text-ink text-meta">
				{save.isSuccess ? t("saved") : ""}
			</p>
		</SecuritySection>
	);
}

type DeviceError = "dismissed" | "unknownService" | "failed";

function Devices({ devices, pushKey }: { devices: Settings["devices"]; pushKey: string }) {
	const t = useTranslations("Notifications.device");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	// Read in the browser after the first paint: the server cannot know what it supports.
	const [state, setState] = useState<PushState | null>(null);
	const [error, setError] = useState<DeviceError | null>(null);
	const [pending, setPending] = useState(false);
	const [removed, setRemoved] = useState(false);
	useEffect(() => {
		pushState()
			.catch((): PushState => ({ kind: "unsupported" }))
			.then(setState);
	}, []);
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: trpc.notifications.settings.queryKey() });
	const register = useMutation(trpc.notifications.registerDevice.mutationOptions());
	const remove = useMutation(trpc.notifications.removeDevice.mutationOptions());

	const fingerprint = state?.kind === "available" ? state.fingerprint : null;
	const current = fingerprint
		? devices.find((device) => device.fingerprint === fingerprint)
		: undefined;

	const run = async (action: () => Promise<DeviceError | null>) => {
		setPending(true);
		setError(null);
		setRemoved(false);
		try {
			setError(await action());
		} catch (cause) {
			const unknown = cause instanceof Error && cause.message === "UNKNOWN_PUSH_SERVICE";
			setError(unknown ? "unknownService" : "failed");
		}
		setState(await pushState().catch((): PushState => ({ kind: "unsupported" })));
		await refresh();
		setPending(false);
	};
	const turnOn = () =>
		run(async () => {
			const keys = await turnPushOn(pushKey);
			if (!keys) return "dismissed";
			await register.mutateAsync(keys);
			return null;
		});
	const removeDevice = (id: string) =>
		run(async () => {
			await remove.mutateAsync({ id });
			if (id === current?.id) await turnPushOff();
			setRemoved(true);
			return null;
		});

	return (
		<SecuritySection id="notifications-device" title={t("heading")} lead={t("lead")}>
			{error && !(error === "dismissed" && state?.kind === "blocked") ? (
				<Notice tone="error" title={t(error)} />
			) : null}
			{state && state.kind !== "available" ? <Notice role="status">{t(state.kind)}</Notice> : null}
			{state?.kind === "available" ? (
				<div className="flex flex-col gap-3">
					{current ? (
						<p className="text-body text-ink">{t("on")}</p>
					) : (
						<p className="max-w-[60ch] text-body text-ink">{t("shared")}</p>
					)}
					<div>
						<Button
							intent="ink"
							isPending={pending}
							pendingLabel={t("pending")}
							onPress={() => void (current ? removeDevice(current.id) : turnOn())}
						>
							{current ? t("turnOff") : t("turnOn")}
						</Button>
					</div>
				</div>
			) : null}
			<p role="status" className="sr-only">
				{removed ? t("removed") : ""}
			</p>
			{devices.length > 0 ? (
				<div className="flex flex-col gap-2">
					<h3 className="type-subtitle text-ink">{t("listHeading")}</h3>
					<ul className="flex flex-col divide-y divide-rule-soft border-rule-soft border-y">
						{devices.map((device) => {
							const name = device.label || t("unknown");
							const date = format.dateTime(device.createdAt, { dateStyle: "medium" });
							return (
								<li
									key={device.id}
									className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3"
								>
									<div className="flex min-w-0 flex-col">
										<span className="flex flex-wrap items-center gap-x-3 text-body text-ink">
											{name}
											{device.id === current?.id ? <Badge>{t("current")}</Badge> : null}
										</span>
										<span className="text-ink-muted text-meta tabular">{t("added", { date })}</span>
									</div>
									<Button
										intent="quiet"
										className="-mx-3"
										aria-label={t("removeLabel", { device: name, date })}
										isDisabled={pending}
										onPress={() => void removeDevice(device.id)}
									>
										{t("remove")}
									</Button>
								</li>
							);
						})}
					</ul>
				</div>
			) : null}
		</SecuritySection>
	);
}
