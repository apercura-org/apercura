"use client";

import { Button, Form, Notice, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { FormFailure, FormGuards, useGuardedForm } from "./form-parts";

const EMPTY = { organization: "", role: "", need: "", volume: "", email: "" };

/**
 * The request for access to the API: who asks, for what, how much. Stored encrypted; an
 * administrator answers by e-mail, so nothing is promised here but that the request was received.
 */
export function ApiRequestForm() {
	const t = useTranslations("ProApi.request");
	const locale = useLocale();
	const trpc = useTRPC();
	const guard = useGuardedForm();
	const [fields, setFields] = useState(EMPTY);
	const submit = useMutation(trpc.proApi.request.mutationOptions({ onError: () => guard.reset() }));
	const bind = (name: keyof typeof EMPTY) => ({
		name,
		value: fields[name],
		onChange: (value: string) => setFields((previous) => ({ ...previous, [name]: value })),
	});

	if (submit.isSuccess) {
		return (
			<Notice tone="success" title={t("doneTitle")} role="status">
				{t("doneBody")}
			</Notice>
		);
	}

	const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const guards = await guard.solve();
		if (guards) submit.mutate({ ...fields, locale, ...guards });
	};
	return (
		<Form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
			<FormFailure error={submit.error} proofFailed={guard.proofFailed} />
			<TextField
				{...bind("organization")}
				label={t("organization")}
				autoComplete="organization"
				minLength={2}
				maxLength={160}
				isRequired
			/>
			<TextField
				{...bind("role")}
				label={t("role")}
				autoComplete="organization-title"
				minLength={2}
				maxLength={120}
				isRequired
			/>
			<TextField
				{...bind("email")}
				label={t("email")}
				description={t("emailHint")}
				type="email"
				autoComplete="email"
				maxLength={254}
				isRequired
			/>
			<TextAreaField
				{...bind("need")}
				label={t("need")}
				description={t("needHint")}
				rows={5}
				minLength={10}
				maxLength={2000}
				isRequired
			/>
			<TextField
				{...bind("volume")}
				label={t("volume")}
				description={t("volumeHint")}
				maxLength={200}
				isRequired
			/>
			<FormGuards
				altcha={guard.altcha}
				website={guard.website}
				onWebsiteChange={guard.setWebsite}
			/>
			<p className="text-meta text-ink-muted">{t("privacy")}</p>
			<div>
				<Button
					intent="stamp"
					type="submit"
					isPending={submit.isPending}
					pendingLabel={t("pending")}
				>
					{t("submit")}
				</Button>
			</div>
		</Form>
	);
}
