"use client";

import { VOICE_LANGUAGES, type VoiceLanguage } from "@apercura/core/voice";
import {
	Button,
	Checkbox,
	Form,
	ListBoxItem,
	Notice,
	Select,
	SkeletonText,
	TextField,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode, sectionHeading } from "../agenda/agenda-shared";

type Loaded = inferRouterOutputs<AppRouter>["voice"]["settings"];
type Settings = Loaded["settings"];

const DAYS = { min: 1, max: 30 } as const;

export function AssistantSettings({ organizationId }: { organizationId: string }) {
	const t = useTranslations("VoiceAssistant.page.settings");
	const trpc = useTRPC();
	const query = useQuery(trpc.voice.settings.queryOptions({ organizationId }));
	return (
		<section aria-labelledby="assistant-settings" className="flex flex-col gap-6">
			<h2 id="assistant-settings" className={sectionHeading}>
				{t("heading")}
			</h2>
			{query.isPending ? (
				<SkeletonText lines={6} label={t("heading")} />
			) : query.isError ? (
				<Notice tone="error">{t("loadFailed")}</Notice>
			) : (
				<SettingsForm organizationId={organizationId} loaded={query.data} />
			)}
		</section>
	);
}

function SettingsForm({ organizationId, loaded }: { organizationId: string; loaded: Loaded }) {
	const t = useTranslations("VoiceAssistant.page.settings");
	const tPage = useTranslations("VoiceAssistant.page");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [draft, setDraft] = useState<Settings>(loaded.settings);
	const [days, setDays] = useState(String(loaded.settings.transcriptDays));
	const [badPhone, setBadPhone] = useState(false);
	const [badDays, setBadDays] = useState(false);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const save = useMutation(trpc.voice.save.mutationOptions());
	const change = (part: Partial<Settings>) => {
		setResult(null);
		setDraft((before) => ({ ...before, ...part }));
	};

	const submit = () => {
		const transcriptDays = Number(days);
		const daysWrong =
			draft.keepTranscripts &&
			!(
				Number.isInteger(transcriptDays) &&
				transcriptDays >= DAYS.min &&
				transcriptDays <= DAYS.max
			);
		setBadDays(daysWrong);
		setBadPhone(false);
		setResult(null);
		if (daysWrong) return;
		save.mutate(
			{
				...draft,
				organizationId,
				practiceName: draft.practiceName?.trim() || null,
				transferNumber: draft.transferNumber?.trim() || null,
				// Without transcripts the field is hidden: whatever it held is not worth a refusal.
				transcriptDays: draft.keepTranscripts ? transcriptDays : loaded.settings.transcriptDays,
			},
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("saved") });
					// Transcripts may just have been erased, too.
					void queryClient.invalidateQueries({ queryKey: trpc.voice.pathKey() });
				},
				onError: (error) => {
					const code = errorCode(error);
					setBadPhone(code === "INVALID_PHONE");
					setResult({
						tone: "error",
						text: t(
							code === "INVALID_PHONE"
								? "checkPhone"
								: code === "NOT_ALLOWED"
									? "notIncluded"
									: "failed",
						),
					});
				},
			},
		);
	};

	return (
		<>
			{loaded.hasLine ? null : <Notice tone="info">{t("noLine")}</Notice>}
			{loaded.hasModel ? null : <Notice tone="info">{t("noModel")}</Notice>}
			{loaded.agendaOpen ? null : (
				<Notice tone="info">
					{t("noAgenda")}{" "}
					<Link href={PRO_ROUTES.agenda} className="link">
						{t("noAgendaLink")}
					</Link>
				</Notice>
			)}
			{loaded.allowed ? null : (
				<Notice tone="info">
					{t("notIncluded")}{" "}
					<Link href={PRO_ROUTES.billing} className="link">
						{t("notIncludedLink")}
					</Link>
				</Notice>
			)}
			<Form
				validationBehavior="aria"
				className="flex max-w-xl flex-col gap-8"
				onSubmit={(event) => {
					event.preventDefault();
					submit();
				}}
			>
				<Checkbox
					isSelected={draft.enabled}
					onChange={(enabled) => change({ enabled })}
					// One that is on can always be switched off.
					isDisabled={!loaded.allowed && !loaded.settings.enabled}
				>
					{t("enabled")}
				</Checkbox>

				<Group legend={t("voice.legend")}>
					<TextField
						label={t("voice.name")}
						description={t("voice.nameHint")}
						value={draft.practiceName ?? ""}
						maxLength={120}
						onChange={(practiceName) => change({ practiceName })}
					/>
					<Select
						label={t("voice.language")}
						selectedKey={draft.language}
						onSelectionChange={(key) =>
							key !== null && change({ language: String(key) as VoiceLanguage })
						}
					>
						{VOICE_LANGUAGES.map((language) => (
							<ListBoxItem
								key={language}
								id={language}
								textValue={t(`voice.languages.${language}`)}
							>
								{t(`voice.languages.${language}`)}
							</ListBoxItem>
						))}
					</Select>
					<div className="flex flex-col gap-1">
						<p className="text-meta font-semibold text-ink-muted">{t("voice.opening")}</p>
						<p lang={loaded.settings.language} className="max-w-[65ch] text-body text-ink">
							{loaded.opening}
						</p>
					</div>
				</Group>

				<Group legend={t("may.legend")} hint={t("may.hint")}>
					<Checkbox isSelected={draft.mayBook} onChange={(mayBook) => change({ mayBook })}>
						{t("may.book")}
					</Checkbox>
					<Checkbox isSelected={draft.mayCancel} onChange={(mayCancel) => change({ mayCancel })}>
						{t("may.cancel")}
					</Checkbox>
					<Checkbox
						isSelected={draft.mayTakeMessages}
						onChange={(mayTakeMessages) => change({ mayTakeMessages })}
					>
						{t("may.message")}
					</Checkbox>
					<Checkbox
						isSelected={draft.mayTakeHomeVisits}
						onChange={(mayTakeHomeVisits) => change({ mayTakeHomeVisits })}
					>
						{t("may.homeVisit")}
					</Checkbox>
				</Group>

				<TextField
					type="tel"
					label={t("transfer")}
					description={t("transferHint")}
					autoComplete="off"
					inputClassName="tabular"
					value={draft.transferNumber ?? ""}
					maxLength={40}
					isInvalid={badPhone}
					errorMessage={t("transferError")}
					onChange={(transferNumber) => {
						setBadPhone(false);
						change({ transferNumber });
					}}
				/>

				<Group legend={t("transcripts.legend")} hint={t("transcripts.hint")}>
					<Checkbox
						isSelected={draft.keepTranscripts}
						onChange={(keepTranscripts) => change({ keepTranscripts })}
					>
						{t("transcripts.keep")}
					</Checkbox>
					{draft.keepTranscripts ? (
						<TextField
							label={t("transcripts.days")}
							inputMode="numeric"
							className="max-w-40"
							inputClassName="tabular"
							value={days}
							maxLength={2}
							isInvalid={badDays}
							errorMessage={t("transcripts.daysError", DAYS)}
							onChange={(value) => {
								setBadDays(false);
								setResult(null);
								setDays(value);
							}}
						/>
					) : null}
				</Group>

				<div className="flex flex-col gap-3">
					<div>
						<Button
							type="submit"
							intent="stamp"
							isPending={save.isPending}
							pendingLabel={tPage("pending")}
						>
							{t("save")}
						</Button>
					</div>
					<ActionStatus result={result} />
				</div>
			</Form>
			{loaded.lineId ? (
				<p className="max-w-[65ch] text-meta text-ink-muted">
					{t("line")} <code className="break-all">{loaded.lineId}</code>
				</p>
			) : null}
		</>
	);
}

function Group({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
	const hintId = useId();
	return (
		<fieldset aria-describedby={hint ? hintId : undefined} className="flex min-w-0 flex-col gap-4">
			<legend className="mb-3 text-body font-semibold text-ink">{legend}</legend>
			{hint ? (
				<p id={hintId} className="max-w-[65ch] text-meta text-ink-muted">
					{hint}
				</p>
			) : null}
			{children}
		</fieldset>
	);
}
