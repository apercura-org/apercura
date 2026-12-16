"use client";

import { type LocumDay, studentsMayReplace } from "@apercura/core/locum";
import {
	Button,
	Checkbox,
	Form,
	ListBoxItem,
	Select,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { LOCUM_FIELDS, type MissionData, missionSchema } from "~/lib/locum-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError, useLocumText } from "./locum-shared";
import { MissionDaysField } from "./mission-days";
import { useFocusInvalid } from "./use-focus-invalid";

type FormData = inferRouterOutputs<AppRouter>["locum"]["missions"]["form"];

/** What the form starts from: an existing mission, or a copy of one. */
type MissionDraft = Omit<MissionData, "siteId"> & { siteId: number | null };

const FACTS = ["homeVisits", "secretariat", "housing", "onCall"] as const;
type FactKey = (typeof FACTS)[number];
const asChoice = (value: boolean | null) => (value === null ? "unknown" : value ? "yes" : "no");

/** A typed amount, "79,5" or "79.5"; null when empty, NaN when it is not a number. */
function amount(text: string): number | null {
	const value = text.trim().replace(/\s/g, "").replace(",", ".");
	if (value === "") return null;
	return /^\d+(\.\d{1,2})?$/.test(value) ? Number(value) : Number.NaN;
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 className="type-title text-ink">{title}</h2>
				{hint ? <p className="max-w-[65ch] text-meta text-ink-muted">{hint}</p> : null}
			</div>
			{children}
		</section>
	);
}

interface MissionFormProps {
	organizationId: string;
	form: FormData;
	labels: LocumLabels;
	initial: MissionDraft | null;
	/** The mission being edited and the revision it was read at. */
	editing?: { missionId: string; revision: number };
	/** Once saved: the mission was edited, or created and its page is opening. */
	onSaved?: () => void;
	onClose?: () => void;
}

/**
 * The mission form, for a new mission, a copy or an edit. A new one is saved as a draft or
 * published at once; an edit keeps the mission's status. The server checks everything again.
 */
export function MissionForm({
	organizationId,
	form: options,
	labels,
	initial,
	editing,
	onSaved,
	onClose,
}: MissionFormProps) {
	const t = useTranslations("Locum.form");
	const text = useLocumText(labels);
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const create = useMutation(trpc.locum.missions.create.mutationOptions());
	const update = useMutation(trpc.locum.missions.update.mutationOptions());
	const open = useMutation(trpc.locum.missions.open.mutationOptions());
	const { form, focusInvalid } = useFocusInvalid();
	const known = options.sites.some((site) => site.id === initial?.siteId);
	const [siteId, setSiteId] = useState<number | null>(
		known ? (initial?.siteId ?? null) : (options.sites[0]?.id ?? null),
	);
	const [days, setDays] = useState<LocumDay[]>(initial?.days ?? []);
	const [retrocession, setRetrocession] = useState(initial?.retrocessionPercent?.toString() ?? "");
	const [daily, setDaily] = useState(
		initial?.dailyMinimumCents ? String(initial.dailyMinimumCents / 100) : "",
	);
	const [title, setTitle] = useState(initial?.title ?? "");
	const [description, setDescription] = useState(initial?.description ?? "");
	const [software, setSoftware] = useState(initial?.software ?? "");
	const [patients, setPatients] = useState(initial?.patientsPerDay?.toString() ?? "");
	const [facts, setFacts] = useState<Record<FactKey, boolean | null>>({
		homeVisits: initial?.homeVisits ?? null,
		secretariat: initial?.secretariat ?? null,
		housing: initial?.housing ?? null,
		onCall: initial?.onCall ?? null,
	});
	const [acceptsStudents, setAcceptsStudents] = useState(initial?.acceptsStudents ?? true);
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	/** Which of the two ways out of a new mission is running. */
	const [publishing, setPublishing] = useState(false);

	const dailyAmount = amount(daily);
	const parsed = missionSchema.safeParse({
		siteId,
		title,
		description,
		retrocessionPercent: amount(retrocession),
		dailyMinimumCents: dailyAmount === null ? null : Math.round(dailyAmount * 100),
		software,
		patientsPerDay: patients.trim() === "" ? null : Number(patients),
		...facts,
		acceptsStudents,
		days,
	});
	const issues = parsed.success ? [] : parsed.error.issues;
	const wrong = (field: string) => submitted && issues.some((issue) => issue.path[0] === field);
	const noRate = submitted && amount(retrocession) === null && dailyAmount === null;
	const pending = create.isPending || update.isPending || open.isPending;

	const saved = () => queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });

	const save = async (data: MissionData, publish: boolean) => {
		if (editing) {
			await update.mutateAsync({ organizationId, ...editing, data });
			await saved();
			onSaved?.();
			return;
		}
		const created = await create.mutateAsync({ organizationId, data });
		// A draft that could not be published is kept: its page says why and offers to try again.
		const published = publish
			? await open
					.mutateAsync({
						organizationId,
						missionId: created.id,
						revision: created.revision,
						event: "publish",
					})
					.then(
						() => true,
						() => false,
					)
			: false;
		await saved();
		onSaved?.();
		router.push({
			pathname: "/pro/remplacements/missions/[id]",
			params: { id: created.id },
			query: published || !publish ? {} : { brouillon: "1" },
		});
	};

	const submit = (publish: boolean) => {
		setPublishing(publish);
		setSubmitted(true);
		setResult(null);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		save(parsed.data, publish).catch((error: unknown) =>
			setResult({ tone: "error", text: errorText(error) }),
		);
	};

	// Enter in a field saves the draft: publishing is always a press of its own button.
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		submit(false);
	};

	const siteText = (site: FormData["sites"][number]) =>
		[site.name, site.addressLine, [site.postcode, site.town].filter(Boolean).join(" ")]
			.filter(Boolean)
			.join(", ");
	const onlySite = options.sites.length === 1 ? options.sites[0] : undefined;

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-4xl gap-12">
				<Group title={t("who.heading")}>
					<p className="text-body text-ink">
						{t("who.practitioner", {
							name: options.practitioner.name,
							occupation: text.occupation(options.practitioner.listingSlug),
						})}
					</p>
					{onlySite ? (
						<p className="text-body text-ink">{siteText(onlySite)}</p>
					) : (
						<Select
							label={t("who.site")}
							selectedKey={siteId === null ? null : String(siteId)}
							onSelectionChange={(key) => key !== null && setSiteId(Number(key))}
							isInvalid={wrong("siteId")}
							errorMessage={t("who.siteInvalid")}
						>
							{options.sites.map((site) => (
								<ListBoxItem key={site.id} id={String(site.id)} textValue={siteText(site)}>
									{siteText(site)}
								</ListBoxItem>
							))}
						</Select>
					)}
				</Group>

				<Group title={t("days.heading")} hint={t("days.hint")}>
					<MissionDaysField
						days={days}
						onChange={setDays}
						text={text}
						error={wrong("days") ? t("days.required") : null}
					/>
				</Group>

				<Group title={t("rate.heading")} hint={t("rate.hint")}>
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label={t("rate.retrocession")}
							description={t("rate.retrocessionHint")}
							value={retrocession}
							onChange={setRetrocession}
							inputMode="decimal"
							maxLength={6}
							isInvalid={noRate || wrong("retrocessionPercent")}
							errorMessage={noRate ? t("rate.required") : t("rate.retrocessionInvalid")}
						/>
						<TextField
							label={t("rate.daily")}
							description={t("rate.dailyHint")}
							value={daily}
							onChange={setDaily}
							inputMode="decimal"
							maxLength={9}
							isInvalid={wrong("dailyMinimumCents")}
							errorMessage={t("rate.dailyInvalid", { max: LOCUM_FIELDS.dailyMinimum })}
						/>
					</div>
				</Group>

				{studentsMayReplace(options.practitioner.professionCode) ? (
					<Group title={t("students.heading")} hint={t("students.hint")}>
						<Checkbox isSelected={acceptsStudents} onChange={setAcceptsStudents}>
							{t("students.accept")}
						</Checkbox>
					</Group>
				) : null}

				<Group title={t("about.heading")} hint={t("about.hint")}>
					<TextField
						label={t("about.title")}
						description={t("about.titleHint")}
						value={title}
						onChange={setTitle}
						maxLength={LOCUM_FIELDS.title}
						isInvalid={wrong("title")}
						errorMessage={t("textInvalid")}
					/>
					<TextAreaField
						label={t("about.description")}
						description={t("about.descriptionHint")}
						value={description}
						onChange={setDescription}
						maxLength={LOCUM_FIELDS.description}
						rows={6}
						isInvalid={wrong("description")}
						errorMessage={t("textInvalid")}
					/>
					<TextField
						label={t("about.software")}
						description={t("about.softwareHint")}
						value={software}
						onChange={setSoftware}
						maxLength={LOCUM_FIELDS.missionSoftware}
						isInvalid={wrong("software")}
						errorMessage={t("textInvalid")}
					/>
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label={t("about.patientsPerDay")}
							value={patients}
							onChange={setPatients}
							inputMode="numeric"
							maxLength={3}
							isInvalid={wrong("patientsPerDay")}
							errorMessage={t("about.patientsPerDayInvalid", { max: LOCUM_FIELDS.patientsPerDay })}
						/>
						{FACTS.map((fact) => (
							<Select
								key={fact}
								label={t(`about.${fact}`)}
								selectedKey={asChoice(facts[fact])}
								onSelectionChange={(key) =>
									setFacts((all) => ({
										...all,
										[fact]: key === "yes" ? true : key === "no" ? false : null,
									}))
								}
							>
								<ListBoxItem id="unknown">{t("about.unknown")}</ListBoxItem>
								<ListBoxItem id="yes">{t("about.yes")}</ListBoxItem>
								<ListBoxItem id="no">{t("about.no")}</ListBoxItem>
							</Select>
						))}
					</div>
				</Group>

				<div className="flex flex-col gap-4">
					<div className="flex flex-wrap gap-3">
						{editing ? (
							<>
								<Button intent="stamp" type="submit" isPending={pending} pendingLabel={t("saving")}>
									{t("save")}
								</Button>
								<Button intent="ink" onPress={() => onClose?.()}>
									{t("close")}
								</Button>
							</>
						) : (
							<>
								<Button
									intent="stamp"
									isPending={pending && publishing}
									pendingLabel={t("saving")}
									onPress={() => submit(true)}
								>
									{t("publish")}
								</Button>
								<Button
									intent="ink"
									type="submit"
									isPending={pending && !publishing}
									pendingLabel={t("saving")}
								>
									{t("draft")}
								</Button>
							</>
						)}
					</div>
					{editing ? null : (
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("publishHint")}</p>
					)}
					<ActionStatus result={result} />
				</div>
			</Form>
		</div>
	);
}

/**
 * The form of a new mission. The router keeps a page just left as it was, so that an unfinished
 * form is found again; a mission already created must not be: the form starts afresh once hidden.
 */
export function NewMissionForm(props: Omit<MissionFormProps, "editing" | "onSaved" | "onClose">) {
	const [version, setVersion] = useState(0);
	const created = useRef(false);
	useEffect(
		() => () => {
			if (!created.current) return;
			created.current = false;
			setVersion((current) => current + 1);
		},
		[],
	);
	return (
		<MissionForm
			key={version}
			{...props}
			onSaved={() => {
				created.current = true;
			}}
		/>
	);
}
