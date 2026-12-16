"use client";

import { type OpeningKind, statesCosts } from "@apercura/core/openings";
import {
	Button,
	Checkbox,
	DatePicker,
	Form,
	ListBoxItem,
	Select,
	TextAreaField,
	TextField,
} from "@apercura/ui";
import { type CalendarDate, parseDate } from "@internationalized/date";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { OPENING_FIELDS, type OpeningData, openingSchema } from "~/lib/openings-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode } from "../agenda/agenda-shared";
import type { Result } from "../locum/locum-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { useOpeningError, useOpeningText } from "./openings-shared";

type FormData = inferRouterOutputs<AppRouter>["openings"]["ofPractice"]["form"];
type Opening = inferRouterOutputs<AppRouter>["openings"]["ofPractice"]["get"];

const FACTS = ["secretariat", "homeVisits"] as const;
type FactKey = (typeof FACTS)[number];
const asChoice = (value: boolean | null) => (value === null ? "unknown" : value ? "yes" : "no");

/** Refusals about what the practitioner wrote, printed under the text itself. */
const TEXT_ERRORS = ["TEXT_NAMES_YOU", "TEXT_HAS_CONTACT"];

/** How far ahead a start may be given by its month. */
const MONTHS_AHEAD = 24;

/** The first day of this month and of the ones that follow, as civil dates. */
function comingMonths(): string[] {
	const now = new Date();
	return Array.from({ length: MONTHS_AHEAD }, (_, index) =>
		new Date(Date.UTC(now.getFullYear(), now.getMonth() + index, 1)).toISOString().slice(0, 10),
	);
}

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

interface OpeningFormProps {
	organizationId: string;
	form: FormData;
	labels: LocumLabels;
	/** The opening being edited. */
	editing?: Opening;
	/** Once saved: the opening was edited, or created and its page is opening. */
	onSaved?: () => void;
	onClose?: () => void;
}

/**
 * The form of an opening. A new one is saved as a draft or published at once; an edit keeps the
 * opening's status. The server checks everything again, and the texts of an anonymous one.
 */
export function OpeningForm({
	organizationId,
	form: options,
	labels,
	editing,
	onSaved,
	onClose,
}: OpeningFormProps) {
	const t = useTranslations("Openings.form");
	const tCommon = useTranslations("Openings.common");
	const text = useOpeningText(labels);
	const errorText = useOpeningError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const create = useMutation(trpc.openings.ofPractice.create.mutationOptions());
	const update = useMutation(trpc.openings.ofPractice.update.mutationOptions());
	const show = useMutation(trpc.openings.ofPractice.show.mutationOptions());
	const { form, focusInvalid } = useFocusInvalid();

	const [months] = useState(comingMonths);
	const start = editing?.available;
	const [kind, setKind] = useState<OpeningKind>(editing?.kind ?? "collaboration");
	const known = options.sites.some((site) => site.id === editing?.siteId);
	const [siteId, setSiteId] = useState<number | null>(
		known ? (editing?.siteId ?? null) : (options.sites[0]?.id ?? null),
	);
	const [from, setFrom] = useState<"asap" | "month" | "date">(
		start ? (start.month ? "month" : "date") : "asap",
	);
	// A month already gone by is chosen again.
	const [month, setMonth] = useState<string | null>(
		start?.month && months.includes(start.from) ? start.from : null,
	);
	const [date, setDate] = useState<CalendarDate | null>(
		start && !start.month ? parseDate(start.from) : null,
	);
	const [days, setDays] = useState(editing?.daysPerWeek?.toString() ?? "");
	const [fee, setFee] = useState(
		editing?.monthlyFeeCents ? String(editing.monthlyFeeCents / 100) : "",
	);
	const [percent, setPercent] = useState(editing?.feePercent?.toString() ?? "");
	const [description, setDescription] = useState(editing?.description ?? "");
	const [software, setSoftware] = useState(editing?.software ?? "");
	const [facts, setFacts] = useState<Record<FactKey, boolean | null>>({
		secretariat: editing?.secretariat ?? null,
		homeVisits: editing?.homeVisits ?? null,
	});
	const [isPublic, setIsPublic] = useState(editing?.isPublic ?? false);
	const [showName, setShowName] = useState(
		editing?.kind === "succession" ? editing.showName : false,
	);
	const [submitted, setSubmitted] = useState(false);
	/** Why the server refused the text, until it changes. */
	const [textError, setTextError] = useState<string | null>(null);
	const [result, setResult] = useState<Result>(null);
	/** Which of the two ways out of a new opening is running. */
	const [publishing, setPublishing] = useState(false);

	const costs = statesCosts(kind);
	const succession = kind === "succession";
	const feeAmount = costs ? amount(fee) : null;
	const chosen = from === "month" ? month : from === "date" ? (date?.toString() ?? null) : null;
	const parsed = openingSchema.safeParse({
		kind,
		siteId,
		available: chosen === null ? null : { from: chosen, month: from === "month" },
		daysPerWeek: amount(days),
		description,
		software,
		...facts,
		monthlyFeeCents: feeAmount === null ? null : Math.round(feeAmount * 100),
		feePercent: costs ? amount(percent) : null,
		isPublic,
		showName: !succession || showName,
	});
	const noStart = from !== "asap" && chosen === null;
	const issues = parsed.success ? [] : parsed.error.issues;
	const wrong = (field: string) => submitted && issues.some((issue) => issue.path[0] === field);
	const twoCosts = issues.some((issue) => issue.message === "oneCost");
	const pending = create.isPending || update.isPending || show.isPending;

	const saved = () => queryClient.invalidateQueries({ queryKey: trpc.openings.pathKey() });

	const save = async (data: OpeningData, publish: boolean) => {
		if (editing) {
			await update.mutateAsync({
				organizationId,
				openingId: editing.id,
				revision: editing.revision,
				data,
			});
			await saved();
			onSaved?.();
			return;
		}
		const created = await create.mutateAsync({ organizationId, data });
		// A draft that could not be published is kept: its page says so and offers to try again.
		const published = publish
			? await show
					.mutateAsync({
						organizationId,
						openingId: created.id,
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
			pathname: "/pro/collaborations/[id]",
			params: { id: created.id },
			query: published || !publish ? {} : { brouillon: "1" },
		});
	};

	const submit = (publish: boolean) => {
		setPublishing(publish);
		setSubmitted(true);
		setResult(null);
		if (!parsed.success || noStart || textError) {
			focusInvalid();
			return;
		}
		save(parsed.data, publish).catch((error: unknown) => {
			if (TEXT_ERRORS.includes(errorCode(error) ?? "")) {
				setTextError(errorText(error));
				focusInvalid();
				return;
			}
			setResult({ tone: "error", text: errorText(error) });
		});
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
				<Group title={t("what.heading")}>
					<p className="text-body text-ink">
						{t("what.practitioner", {
							name: options.practitioner.name,
							occupation: text.occupation(options.practitioner.listingSlug),
						})}
					</p>
					<div className="grid gap-4 sm:grid-cols-2">
						<Select
							label={t("what.kind")}
							description={editing && editing.status !== "draft" ? t("what.kindLocked") : undefined}
							isDisabled={editing !== undefined && editing.status !== "draft"}
							selectedKey={kind}
							onSelectionChange={(key) => {
								if (key === null) return;
								setKind(key as OpeningKind);
								setTextError(null);
							}}
						>
							{options.kinds.map((item) => (
								<ListBoxItem key={item} id={item}>
									{tCommon(`kind.${item}`)}
								</ListBoxItem>
							))}
						</Select>
						{onlySite ? null : (
							<Select
								label={t("what.site")}
								selectedKey={siteId === null ? null : String(siteId)}
								onSelectionChange={(key) => key !== null && setSiteId(Number(key))}
								isInvalid={wrong("siteId")}
								errorMessage={t("what.siteInvalid")}
							>
								{options.sites.map((site) => (
									<ListBoxItem key={site.id} id={String(site.id)} textValue={siteText(site)}>
										{siteText(site)}
									</ListBoxItem>
								))}
							</Select>
						)}
					</div>
					{onlySite ? <p className="text-body text-ink">{siteText(onlySite)}</p> : null}
				</Group>

				<Group title={t("when.heading")}>
					<div className="grid gap-4 sm:grid-cols-2">
						<Select
							label={t("when.from")}
							selectedKey={from}
							onSelectionChange={(key) => key !== null && setFrom(key as "asap" | "month" | "date")}
						>
							<ListBoxItem id="asap">{tCommon("asap")}</ListBoxItem>
							<ListBoxItem id="month">{t("when.aMonth")}</ListBoxItem>
							<ListBoxItem id="date">{t("when.aDate")}</ListBoxItem>
						</Select>
						{from === "month" ? (
							<Select
								label={t("when.month")}
								selectedKey={month}
								onSelectionChange={(key) => setMonth(key === null ? null : String(key))}
								isInvalid={submitted && noStart}
								errorMessage={t("when.monthRequired")}
							>
								{months.map((item) => (
									<ListBoxItem key={item} id={item}>
										{text.month(item)}
									</ListBoxItem>
								))}
							</Select>
						) : null}
						{from === "date" ? (
							<DatePicker
								label={t("when.date")}
								value={date}
								onChange={setDate}
								isInvalid={submitted && noStart}
								errorMessage={t("when.dateRequired")}
							/>
						) : null}
						<TextField
							label={t("when.days")}
							description={t("when.daysHint")}
							value={days}
							onChange={setDays}
							inputMode="decimal"
							maxLength={3}
							isInvalid={wrong("daysPerWeek")}
							errorMessage={t("when.daysInvalid")}
						/>
					</div>
				</Group>

				{costs ? (
					<Group title={t("cost.heading")} hint={t("cost.hint")}>
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField
								label={t("cost.monthly")}
								value={fee}
								onChange={setFee}
								inputMode="decimal"
								maxLength={9}
								isInvalid={wrong("monthlyFeeCents")}
								errorMessage={t("cost.monthlyInvalid", { max: OPENING_FIELDS.monthlyFee })}
							/>
							<TextField
								label={t("cost.percent")}
								value={percent}
								onChange={setPercent}
								inputMode="decimal"
								maxLength={6}
								isInvalid={wrong("feePercent")}
								errorMessage={twoCosts ? t("cost.onlyOne") : t("cost.percentInvalid")}
							/>
						</div>
					</Group>
				) : null}

				<Group title={t("about.heading")} hint={t("about.hint")}>
					<TextAreaField
						label={t("about.description")}
						description={succession ? t("about.successionHint") : t("about.descriptionHint")}
						value={description}
						onChange={(value) => {
							setDescription(value);
							setTextError(null);
						}}
						maxLength={OPENING_FIELDS.description}
						rows={6}
						isInvalid={wrong("description") || textError !== null}
						errorMessage={textError ?? t("textInvalid")}
					/>
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label={t("about.software")}
							description={t("about.softwareHint")}
							value={software}
							onChange={(value) => {
								setSoftware(value);
								setTextError(null);
							}}
							maxLength={OPENING_FIELDS.software}
							isInvalid={wrong("software")}
							errorMessage={t("textInvalid")}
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

				<Group title={t("who.heading")} hint={t("who.members")}>
					{succession ? (
						<div className="flex flex-col gap-1">
							<Checkbox
								isSelected={showName}
								onChange={(next) => {
									setShowName(next);
									setTextError(null);
								}}
							>
								{t("who.showName")}
							</Checkbox>
							<p className="max-w-[65ch] text-meta text-ink-muted">{t("who.showNameHint")}</p>
						</div>
					) : null}
					<div className="flex flex-col gap-1">
						<Checkbox
							isSelected={isPublic}
							onChange={(next) => {
								setIsPublic(next);
								setTextError(null);
							}}
						>
							{t("who.public")}
						</Checkbox>
						<p className="max-w-[65ch] text-meta text-ink-muted">
							{t("who.publicHint")} {succession ? null : t("who.publicNoName")}
						</p>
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
 * The form of a new opening. The router keeps a page just left as it was, so that an unfinished
 * form is found again; an opening already created must not be: the form starts afresh once hidden.
 */
export function NewOpeningForm(props: Omit<OpeningFormProps, "editing" | "onSaved" | "onClose">) {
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
		<OpeningForm
			key={version}
			{...props}
			onSaved={() => {
				created.current = true;
			}}
		/>
	);
}
