"use client";

import {
	PRACTICE_SITE_LIMITS,
	PRACTICE_SITE_THEMES,
	type PracticeSiteTheme,
} from "@apercura/core/practice-site";
import {
	Button,
	Checkbox,
	Form,
	Notice,
	Radio,
	RadioGroup,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { type PracticeSiteInput, practiceSiteSchema } from "~/lib/practice-site-schema";
import { SITE_THEMES } from "~/lib/practice-site-themes";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EditorSection, issueKey } from "../editor/editor-section";
import { type SaveResult, SaveStatus } from "../save-status";
import { Publication } from "./publication";
import { SectionsField } from "./sections-field";

type EditorData = inferRouterOutputs<AppRouter>["practiceSite"]["get"];
type Field = "slug" | "welcome" | "legalName" | "legalAddress" | "legalSiret";

/** The issues this editor words itself; the others are the page editor's. */
const OWN_ISSUES = [
	"slug.length",
	"slug.format",
	"slug.reserved",
	"slug.taken",
	"siret",
	"confirm",
] as const;

/** The look in three strokes: its header, its page and its button. Decorative, the name says it. */
function Swatch({ theme }: { theme: PracticeSiteTheme }) {
	const { light } = SITE_THEMES[theme];
	return (
		<span
			aria-hidden="true"
			className="inline-flex h-11 w-16 shrink-0 flex-col overflow-hidden rounded-field border border-field-edge"
			style={{ background: light.ground }}
		>
			<span className="flex h-6 items-end p-1" style={{ background: light.band }}>
				<span className="h-2 w-5 rounded-full" style={{ background: light.action }} />
			</span>
			<span className="mx-1 mt-1 h-1 w-8 rounded-full" style={{ background: light.link }} />
		</span>
	);
}

/** `/pro/site`: the address, the look, the sections, the welcome text and the legal notice. */
export function PracticeSiteEditor({
	organizationId,
	data,
}: {
	organizationId: string;
	data: EditorData;
}) {
	const t = useTranslations("PracticeSiteEditor");
	const tEditor = useTranslations("Editor");
	const router = useRouter();
	const trpc = useTRPC();
	const save = useMutation(trpc.practiceSite.save.mutationOptions());
	const [values, setValues] = useState<PracticeSiteInput>(data.values);
	const [stored, setStored] = useState(data.values as PracticeSiteInput);
	const [issues, setIssues] = useState<Partial<Record<Field | "legalConfirmed", string>>>({});
	const [result, setResult] = useState<SaveResult>(null);
	const [refusals, setRefusals] = useState(0);
	const form = useRef<HTMLDivElement>(null);
	const published = data.publishedAt !== null;

	useEffect(() => {
		if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}, [refusals]);

	const set = (patch: Partial<PracticeSiteInput>) => {
		setResult(null);
		setValues((current) => ({ ...current, ...patch }));
		setIssues((current) =>
			Object.fromEntries(Object.entries(current).filter(([field]) => !(field in patch))),
		);
	};
	const refuse = (found: typeof issues, text = tEditor("failure.invalid")) => {
		setIssues(found);
		setResult({ tone: "error", text });
		setRefusals((count) => count + 1);
	};
	const issueText = (field: keyof typeof issues) => {
		const issue = issues[field];
		if (!issue) return undefined;
		const own = OWN_ISSUES.find((known) => known === issue);
		return own ? t(`issues.${own}`) : tEditor(issueKey(issue) as never);
	};
	const field = (name: Field) => ({
		value: values[name] ?? "",
		onChange: (value: string) => {
			const legal = name.startsWith("legal") && value !== (values[name] ?? "");
			// The owner confirms the facts as they stand: changing one asks them again.
			// An emptied field is one left out, as it is stored.
			set({
				[name]: name === "slug" ? value : value || null,
				...(legal ? { legalConfirmed: false } : {}),
			});
		},
		isInvalid: issues[name] !== undefined,
		errorMessage: issueText(name),
	});

	const onSave = (event: FormEvent) => {
		event.preventDefault();
		const parsed = practiceSiteSchema.safeParse(values);
		if (!parsed.success) {
			return refuse(
				Object.fromEntries(
					parsed.error.issues.toReversed().map((issue) => [issue.path[0], issue.message]),
				),
			);
		}
		// A public site cannot be without its legal notice: the owner unpublishes it first.
		if (published && !parsed.data.legalConfirmed) return refuse({ legalConfirmed: "confirm" });
		setIssues({});
		save.mutate(
			{ organizationId, ...parsed.data },
			{
				onSuccess: () => {
					setValues(parsed.data);
					setStored(parsed.data);
					setResult({ tone: "success", text: t(published ? "savedPublic" : "savedDraft") });
					router.refresh();
				},
				onError: ({ message }) => {
					if (message === "SLUG_TAKEN") refuse({ slug: "slug.taken" });
					else setResult({ tone: "error", text: tEditor("failure.generic") });
				},
			},
		);
	};

	return (
		<div className="flex max-w-[52rem] flex-col gap-12">
			{published && data.url && data.pagePublished ? (
				<Notice tone="success" title={t("online.title")} role="none">
					<a href={data.url} target="_blank" rel="noopener" className="link break-all">
						{data.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
						<span className="sr-only"> {t("publication.newTab")}</span>
					</a>
				</Notice>
			) : null}
			{data.pagePublished ? null : (
				<Notice tone="info" title={t("pageMissing.title")} role="none">
					<Link href={PRO_ROUTES.onboarding} className="link">
						{tEditor("unpublished.link")}
					</Link>
				</Notice>
			)}
			<div ref={form}>
				<Form
					onSubmit={onSave}
					validationBehavior="aria"
					aria-label={t("formLabel")}
					className="flex flex-col gap-12"
				>
					<EditorSection
						id="site-address"
						title={t("address.heading")}
						lead={published ? t("address.leadPublic") : t("address.lead")}
					>
						<TextField
							{...field("slug")}
							label={t("address.label")}
							description={t("address.hint", {
								address: `${data.address.before.replace(/^https?:\/\//, "")}${values.slug.trim().toLowerCase() || "…"}${data.address.after}`,
							})}
							maxLength={PRACTICE_SITE_LIMITS.slugMax}
							autoComplete="off"
							className="max-w-[32rem]"
						/>
					</EditorSection>

					<EditorSection id="site-theme" title={t("theme.heading")} lead={t("theme.lead")}>
						<RadioGroup
							label={t("theme.label")}
							value={values.theme}
							onChange={(theme) => set({ theme: theme as PracticeSiteTheme })}
						>
							{PRACTICE_SITE_THEMES.map((theme) => (
								<Radio key={theme} value={theme}>
									<span className="flex items-center gap-4 py-1">
										<Swatch theme={theme} />
										<span className="flex flex-col">
											<span className="font-semibold">{t(`theme.names.${theme}`)}</span>{" "}
											<span className="text-meta text-ink-muted">
												{t(`theme.descriptions.${theme}`)}
											</span>
										</span>
									</span>
								</Radio>
							))}
						</RadioGroup>
					</EditorSection>

					<EditorSection id="site-sections" title={t("sections.heading")} lead={t("sections.lead")}>
						<SectionsField
							sections={values.sections}
							filled={data.filled}
							labelledBy="site-sections"
							onChange={(sections) => set({ sections })}
						/>
					</EditorSection>

					<EditorSection id="site-welcome" title={t("welcome.heading")} lead={t("welcome.lead")}>
						<TextAreaField
							{...field("welcome")}
							label={t("welcome.label")}
							description={tEditor("presentation.bioHint", { max: PRACTICE_SITE_LIMITS.welcome })}
							maxLength={PRACTICE_SITE_LIMITS.welcome}
							className="max-w-[60ch]"
						/>
					</EditorSection>

					<EditorSection id="site-legal" title={t("legal.heading")} lead={t("legal.lead")}>
						<TextField
							{...field("legalName")}
							label={t("legal.name")}
							description={t("legal.nameHint")}
							maxLength={PRACTICE_SITE_LIMITS.legalName}
							className="max-w-[60ch]"
						/>
						<TextAreaField
							{...field("legalAddress")}
							label={t("legal.address")}
							description={t("legal.addressHint")}
							maxLength={PRACTICE_SITE_LIMITS.legalAddress}
							className="max-w-[60ch]"
						/>
						<TextField
							{...field("legalSiret")}
							label={t("legal.siret")}
							description={t("legal.siretHint")}
							inputMode="numeric"
							maxLength={20}
							className="max-w-[20rem]"
						/>
						<p className="max-w-[60ch] text-meta text-ink-muted">{t("legal.host")}</p>
						<Checkbox
							isSelected={values.legalConfirmed}
							onChange={(legalConfirmed) => set({ legalConfirmed })}
							isInvalid={issues.legalConfirmed !== undefined}
							errorMessage={issueText("legalConfirmed")}
						>
							{t("legal.confirm")}
						</Checkbox>
					</EditorSection>

					<div className="flex flex-col gap-4">
						<div>
							<Button
								type="submit"
								intent="stamp"
								size="lg"
								isPending={save.isPending}
								pendingLabel={tEditor("pending")}
							>
								{t("save")}
							</Button>
						</div>
						<SaveStatus result={result} />
					</div>
				</Form>
			</div>
			<Publication
				organizationId={organizationId}
				published={published}
				saved={data.saved}
				pagePublished={data.pagePublished}
				legalConfirmed={stored.legalConfirmed && data.saved}
				modified={JSON.stringify(values) !== JSON.stringify(stored)}
			/>
		</div>
	);
}
