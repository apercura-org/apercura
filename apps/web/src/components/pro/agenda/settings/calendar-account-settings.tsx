"use client";

import { Button, Form, Notice, Switch } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";
import type { AccountProvider } from "~/server/booking/calendar-sync/accounts/config";
import type { AccountOutcome } from "~/server/booking/calendar-sync/accounts/connect";
import { useTRPC } from "~/trpc/client";
import type { CalendarTarget } from "./calendar-sync-settings";
import { useSyncError } from "./use-sync-error";

/** How the return from Google or Microsoft went, and the calendar it was for when it is known. */
export interface AccountReturn {
	outcome: AccountOutcome;
	calendarId: string | null;
}

export const isAccountProvider = (value: string): value is AccountProvider =>
	value === "google" || value === "microsoft";

/** Leaves for the provider's own page; a failure to get there is the only thing said here. */
function useConnect(target: CalendarTarget) {
	const trpc = useTRPC();
	const locale = useLocale();
	const start = useMutation(trpc.calendarSync.startAccount.mutationOptions());
	const [leaving, setLeaving] = useState(false);
	// "Back" from the provider's page may show this one as it was left: the button works again.
	useEffect(() => {
		const stay = () => setLeaving(false);
		window.addEventListener("pageshow", stay);
		return () => window.removeEventListener("pageshow", stay);
	}, []);
	return {
		error: start.error,
		isPending: start.isPending || leaving,
		connect: (provider: AccountProvider, withWriting: boolean) =>
			start.mutate(
				{ ...target, provider, withWriting, locale },
				{
					onSuccess: ({ url }) => {
						setLeaving(true);
						window.location.assign(url);
					},
				},
			),
	};
}

/** What the provider will ask, in the words of this site, before going there. */
export function AccountForm({
	target,
	provider,
}: {
	target: CalendarTarget;
	provider: AccountProvider;
}) {
	const t = useTranslations("Agenda.settings.syncAccount");
	const messageOf = useSyncError({ account: true });
	const { connect, isPending, error } = useConnect(target);
	const [withWriting, setWithWriting] = useState(false);
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		connect(provider, withWriting);
	};
	return (
		<Form onSubmit={onSubmit} className="flex flex-col gap-5" validationBehavior="aria">
			<p className="max-w-[65ch] text-body text-ink">{t(`reads.${provider}`)}</p>
			<div className="flex flex-col gap-1">
				<Switch isSelected={withWriting} onChange={setWithWriting}>
					{t("withWriting")}
				</Switch>
				<p className="max-w-[65ch] ps-15 text-meta text-ink-muted">{t(`writes.${provider}`)}</p>
			</div>
			{error ? <Notice tone="error">{messageOf(error)}</Notice> : null}
			<div>
				<Button type="submit" intent="ink" isPending={isPending}>
					{t(`continue.${provider}`)}
				</Button>
			</div>
		</Form>
	);
}

/** One more trip to the provider: the access ended, or writing was never allowed. */
export function ConnectAgain({
	target,
	provider,
	withWriting,
	label,
}: {
	target: CalendarTarget;
	provider: AccountProvider;
	withWriting: boolean;
	label: string;
}) {
	const messageOf = useSyncError({ account: true });
	const { connect, isPending, error } = useConnect(target);
	return (
		<div className="flex flex-col items-start gap-3">
			<Button intent="ink" isPending={isPending} onPress={() => connect(provider, withWriting)}>
				{label}
			</Button>
			{error ? <Notice tone="error">{messageOf(error)}</Notice> : null}
		</div>
	);
}
