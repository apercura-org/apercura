"use client";

import { Button, Form, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { FormEvent } from "react";
import { useTRPC } from "~/trpc/client";
import { FormFailure, FormGuards, useGuardedForm } from "./form-parts";
import { fieldError, OptoutFields, useOptoutFields } from "./optout-fields";

/**
 * "Do not contact me about your services": an e-mail address, a phone number, a page, at least
 * one. The answer is the same whether or not it was already recorded.
 */
export function OptoutForm() {
	const t = useTranslations("ProApi.optoutForm");
	const errors = useTranslations("ProApi.errors");
	const trpc = useTRPC();
	const guard = useGuardedForm();
	const state = useOptoutFields();
	const submit = useMutation(trpc.proApi.optOut.mutationOptions({ onError: () => guard.reset() }));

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
		if (guards) submit.mutate({ ...state.values, ...guards });
	};
	const refused = fieldError(submit.error?.message, (code) => errors(code));
	return (
		<Form
			onSubmit={onSubmit}
			validationErrors={refused ?? undefined}
			className="flex max-w-2xl flex-col gap-6"
		>
			<FormFailure error={refused ? null : submit.error} proofFailed={guard.proofFailed} />
			<p className="text-body text-ink">{t("fieldsIntro")}</p>
			<OptoutFields state={state} />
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
