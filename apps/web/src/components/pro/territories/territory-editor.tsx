"use client";

import { TERRITORY_LIMITS, type TerritoryDraftStatus } from "@apercura/core/territories";
import { Button, FileTrigger, Form, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { territoryContentSchema } from "~/lib/territory-schema";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { useFieldErrors, useTerritoryError } from "./use-territory-error";

interface Draft {
	introduction: string | null;
	website: string | null;
	contactName: string | null;
	contactEmail: string | null;
	contactPhone: string | null;
	logoUrl: string | null;
	revision: number;
	status: TerritoryDraftStatus;
}

type Result = { tone: "success" | "error"; text: string } | null;

/**
 * The territory's logo and text. Saving keeps a draft; sending saves it first, so that an
 * administrator reads what is on the screen.
 */
export function TerritoryEditor({ territoryId, draft }: { territoryId: string; draft: Draft }) {
	const t = useTranslations("Territories.manage");
	const router = useRouter();
	const trpc = useTRPC();
	const refusal = useTerritoryError();
	const fieldErrors = useFieldErrors();
	const { form, focusInvalid } = useFocusInvalid();
	const [values, setValues] = useState({
		introduction: draft.introduction ?? "",
		website: draft.website ?? "",
		contactName: draft.contactName ?? "",
		contactEmail: draft.contactEmail ?? "",
		contactPhone: draft.contactPhone ?? "",
	});
	const [revision, setRevision] = useState(draft.revision);
	const [logoUrl, setLogoUrl] = useState(draft.logoUrl);
	const [uploading, setUploading] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	const [logoResult, setLogoResult] = useState<Result>(null);
	const save = useMutation(trpc.territories.save.mutationOptions());
	const submit = useMutation(trpc.territories.submit.mutationOptions());
	const removeLogo = useMutation(
		trpc.territories.removeLogo.mutationOptions({
			onSuccess: (saved) => {
				setRevision(saved.revision);
				setLogoUrl(null);
				setLogoResult({ tone: "success", text: t("logoRemoved") });
				router.refresh();
			},
			onError: (error) => setLogoResult({ tone: "error", text: refusal(error) }),
		}),
	);
	const parsed = territoryContentSchema.safeParse(values);
	const errors = submitted && !parsed.success ? fieldErrors(parsed.error) : {};

	const write = async (send: boolean) => {
		setSubmitted(true);
		setResult(null);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		try {
			const saved = await save.mutateAsync({ territoryId, revision, content: parsed.data });
			setRevision(saved.revision);
			if (send) await submit.mutateAsync({ territoryId, revision: saved.revision });
			setResult({ tone: "success", text: t(send ? "sent" : "saved") });
		} catch (error) {
			setResult({ tone: "error", text: refusal(error) });
		}
		router.refresh();
	};

	const upload = async (files: FileList | null) => {
		const file = files?.[0];
		if (!file) return;
		setUploading(true);
		setLogoResult(null);
		const body = new FormData();
		body.set("territoryId", territoryId);
		body.set("file", file);
		try {
			const response = await fetch("/api/pro/territory-logo", { method: "POST", body });
			const answer = (await response.json().catch(() => ({}))) as {
				url?: string;
				revision?: number;
				error?: string;
			};
			if (response.ok && answer.url && answer.revision) {
				setLogoUrl(answer.url);
				setRevision(answer.revision);
				setLogoResult({ tone: "success", text: t("logoSaved") });
				router.refresh();
			} else {
				setLogoResult({ tone: "error", text: refusal({ message: answer.error }) });
			}
		} catch (error) {
			setLogoResult({ tone: "error", text: refusal(error) });
		} finally {
			setUploading(false);
		}
	};

	const field = (name: keyof typeof values) => ({
		value: values[name],
		onChange: (value: string) => setValues((before) => ({ ...before, [name]: value })),
		isInvalid: errors[name] !== undefined,
		errorMessage: errors[name],
	});

	return (
		<div className="flex flex-col gap-10">
			<section aria-labelledby="territory-logo" className="flex flex-col gap-4">
				<h2 id="territory-logo" className="type-title text-ink">
					{t("logoHeading")}
				</h2>
				<div className="flex flex-wrap items-center gap-6">
					{logoUrl ? (
						// biome-ignore lint/performance/noImgElement: a small re-encoded WebP from our storage.
						<img
							src={logoUrl}
							alt={t("logoCurrent")}
							className="max-h-24 w-auto max-w-full rounded-field"
						/>
					) : (
						<p className="text-body text-ink-muted">{t("noLogo")}</p>
					)}
					<div className="flex flex-wrap gap-3">
						<FileTrigger
							acceptedFileTypes={["image/jpeg", "image/png", "image/webp"]}
							onSelect={(files) => void upload(files)}
							isPending={uploading}
							pendingLabel={t("pending")}
						>
							{logoUrl ? t("replaceLogo") : t("addLogo")}
						</FileTrigger>
						{logoUrl ? (
							<Button
								intent="quiet"
								isPending={removeLogo.isPending}
								pendingLabel={t("pending")}
								onPress={() => removeLogo.mutate({ territoryId, revision })}
							>
								{t("removeLogo")}
							</Button>
						) : null}
					</div>
				</div>
				<p className="text-meta text-ink-muted">{t("logoHint")}</p>
				<ActionStatus result={logoResult} />
			</section>

			<section aria-labelledby="territory-text" className="flex flex-col gap-4">
				<h2 id="territory-text" className="type-title text-ink">
					{t("textHeading")}
				</h2>
				<div ref={form}>
					<Form
						onSubmit={(event: FormEvent) => {
							event.preventDefault();
							void write(false);
						}}
						validationBehavior="aria"
						className="gap-5"
					>
						<TextAreaField
							label={t("introduction")}
							description={t("introductionHint", { max: TERRITORY_LIMITS.introduction })}
							rows={12}
							{...field("introduction")}
						/>
						<TextField
							label={t("website")}
							type="url"
							description={t("websiteHint")}
							{...field("website")}
						/>
						<TextField
							label={t("contactName")}
							description={t("contactNameHint")}
							{...field("contactName")}
						/>
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField label={t("contactEmail")} type="email" {...field("contactEmail")} />
							<TextField label={t("contactPhone")} type="tel" {...field("contactPhone")} />
						</div>
						<p className="max-w-[65ch] text-body text-ink">{t("reviewNote")}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								type="submit"
								intent="ink"
								isPending={save.isPending}
								isDisabled={submit.isPending}
								pendingLabel={t("pending")}
							>
								{t("save")}
							</Button>
							<Button
								intent="stamp"
								isPending={submit.isPending}
								isDisabled={save.isPending}
								pendingLabel={t("pending")}
								onPress={() => void write(true)}
							>
								{t("send")}
							</Button>
						</div>
						<ActionStatus result={result} />
					</Form>
				</div>
			</section>
		</div>
	);
}
