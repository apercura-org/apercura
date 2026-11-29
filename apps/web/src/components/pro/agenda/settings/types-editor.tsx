"use client";

import { Button, Form, ListBoxItem, Select, Switch, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, errorCode } from "../agenda-shared";
import { ServiceAreaEditor } from "./service-area-editor";
import {
	type AppointmentType,
	type AreaCommune,
	type CalendarEditorProps,
	int,
} from "./settings-shared";

export function TypesEditor({ organizationId, calendar, onChanged }: CalendarEditorProps) {
	const t = useTranslations("Agenda.settings.types");
	const [adding, setAdding] = useState(false);
	return (
		<div className="flex flex-col gap-6">
			<ul className="flex flex-col gap-10">
				{calendar.types.map((type) => (
					<li key={type.id}>
						<TypeForm
							organizationId={organizationId}
							calendarId={calendar.id}
							type={type}
							onSaved={onChanged}
						/>
					</li>
				))}
				{adding ? (
					<li>
						<TypeForm
							organizationId={organizationId}
							calendarId={calendar.id}
							type={null}
							onSaved={async () => {
								setAdding(false);
								await onChanged();
							}}
						/>
					</li>
				) : null}
			</ul>
			{adding ? null : (
				<div>
					<Button intent="ink" onPress={() => setAdding(true)}>
						{t("add")}
					</Button>
				</div>
			)}
		</div>
	);
}

function TypeForm({
	organizationId,
	calendarId,
	type,
	onSaved,
}: {
	organizationId: string;
	calendarId: string;
	type: AppointmentType | null;
	onSaved: () => Promise<unknown>;
}) {
	const t = useTranslations("Agenda.settings.types");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const save = useMutation(trpc.calendar.saveType.mutationOptions());
	const [name, setName] = useState(type?.name ?? t("newName"));
	const [duration, setDuration] = useState(String(type?.durationMin ?? 30));
	const [before, setBefore] = useState(String(type?.beforeMin ?? 0));
	const [after, setAfter] = useState(String(type?.afterMin ?? 0));
	const [audience, setAudience] = useState<"all" | "new" | "existing">(
		(type?.audience as "all" | "new" | "existing" | undefined) ?? "all",
	);
	const [active, setActive] = useState(type?.active ?? true);
	const [location, setLocation] = useState<"site" | "home">(
		type?.location === "home" ? "home" : "site",
	);
	// A type turned into a home visit starts with the nurses' usual 15 minutes of travel.
	const [travel, setTravel] = useState(String(type?.location === "home" ? type.travelMin : 15));
	const [area, setArea] = useState<AreaCommune[]>(type?.serviceArea ?? []);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const durationValue = int(duration);
	const beforeValue = int(before);
	const afterValue = int(after);
	const travelValue = int(travel);
	const atHome = location === "home";
	const invalid = {
		name: name.trim() === "",
		duration: !(durationValue >= 5 && durationValue <= 480),
		before: !(beforeValue >= 0 && beforeValue <= 240),
		after: !(afterValue >= 0 && afterValue <= 240),
		travel: atHome && !(travelValue >= 0 && travelValue <= 240),
		area: atHome && active && area.length === 0,
	};
	const headingId = `type-${type?.id ?? "new"}`;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		if (invalid.area) {
			setResult({ tone: "error", text: t("areaRequired") });
			return;
		}
		if (Object.values(invalid).some(Boolean)) return;
		save.mutate(
			{
				organizationId,
				calendarId,
				...(type ? { typeId: type.id } : {}),
				name: name.trim(),
				durationMin: durationValue,
				beforeMin: beforeValue,
				afterMin: afterValue,
				audience,
				active,
				location,
				travelMin: atHome ? travelValue : 0,
				serviceAreaCodes: atHome ? area.map((commune) => commune.code) : [],
			},
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("saved") });
					void onSaved();
				},
				onError: (error) =>
					setResult({
						tone: "error",
						text: errorCode(error) === "AREA_REQUIRED" ? t("areaRequired") : tCommon("failed"),
					}),
			},
		);
	};

	return (
		<Form
			onSubmit={onSubmit}
			aria-labelledby={headingId}
			className="flex flex-col gap-4"
			validationBehavior="aria"
		>
			<h3 id={headingId} className="type-subtitle text-ink">
				{type ? type.name : t("add")}
				<span className="ms-3 text-meta font-normal text-ink-muted tabular">
					{type?.location === "home"
						? t("summaryHome", { duration: type.durationMin })
						: t("summary", { duration: type?.durationMin ?? durationValue })}
					{type && !type.active ? ` · ${t("inactive")}` : ""}
				</span>
			</h3>
			<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<TextField
					label={t("name")}
					value={name}
					onChange={setName}
					maxLength={80}
					isRequired
					isInvalid={invalid.name}
					errorMessage={t("invalidName")}
					className="sm:col-span-2"
				/>
				<TextField
					label={t("duration")}
					value={duration}
					onChange={setDuration}
					inputMode="numeric"
					isRequired
					isInvalid={invalid.duration}
					errorMessage={t("invalidDuration")}
				/>
				<Select
					label={t("audience")}
					selectedKey={audience}
					onSelectionChange={(key) => key !== null && setAudience(key as typeof audience)}
				>
					<ListBoxItem id="all">{t("audienceAll")}</ListBoxItem>
					<ListBoxItem id="new">{t("audienceNew")}</ListBoxItem>
					<ListBoxItem id="existing">{t("audienceExisting")}</ListBoxItem>
				</Select>
				<TextField
					label={t("before")}
					value={before}
					onChange={setBefore}
					inputMode="numeric"
					isInvalid={invalid.before}
					errorMessage={t("invalidMinutes")}
				/>
				<TextField
					label={t("after")}
					value={after}
					onChange={setAfter}
					inputMode="numeric"
					isInvalid={invalid.after}
					errorMessage={t("invalidMinutes")}
				/>
				<Select
					label={t("location")}
					selectedKey={location}
					onSelectionChange={(key) => key !== null && setLocation(key as typeof location)}
					className="sm:col-span-2"
				>
					<ListBoxItem id="site">{t("locationSite")}</ListBoxItem>
					<ListBoxItem id="home">{t("locationHome")}</ListBoxItem>
				</Select>
				{atHome ? (
					<TextField
						label={t("travel")}
						description={t("travelHint")}
						value={travel}
						onChange={setTravel}
						inputMode="numeric"
						isInvalid={invalid.travel}
						errorMessage={t("invalidMinutes")}
						className="sm:col-span-2"
					/>
				) : null}
				<div className="flex items-end sm:col-span-2">
					<Switch isSelected={active} onChange={setActive}>
						{t("active")}
					</Switch>
				</div>
			</div>
			{atHome ? (
				<ServiceAreaEditor
					organizationId={organizationId}
					calendarId={calendarId}
					headingId={`${headingId}-area`}
					area={area}
					onChange={setArea}
				/>
			) : null}
			<div>
				<Button type="submit" intent="ink" isPending={save.isPending}>
					{t("save")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</Form>
	);
}
