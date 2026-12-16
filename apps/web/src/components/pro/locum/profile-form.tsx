"use client";

import { Button, Checkbox, Form, TextAreaField, TextField } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { LOCUM_FIELDS, locumProfileSchema } from "~/lib/locum-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError } from "./locum-shared";
import { type Town, TownField } from "./town-field";
import { useFocusInvalid } from "./use-focus-invalid";

type Profile = NonNullable<inferRouterOutputs<AppRouter>["locum"]["profile"]["get"]["profile"]>;

/** The person's own answers as a locum; who they are comes from their page, above the form. */
export function LocumProfileForm({ initial }: { initial: Profile | null }) {
	const t = useTranslations("Locum.profile");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const errorText = useLocumError();
	const save = useMutation(trpc.locum.profile.save.mutationOptions());
	const { form, focusInvalid } = useFocusInvalid();
	const [town, setTown] = useState<{ town: Town | null; text: string }>({
		town: initial?.town ?? null,
		text: "",
	});
	const [radius, setRadius] = useState(
		String(initial?.travelRadiusKm ?? LOCUM_FIELDS.radiusDefault),
	);
	const [software, setSoftware] = useState((initial?.software ?? []).join(", "));
	const [phone, setPhone] = useState(initial?.phone ?? "");
	const [presentation, setPresentation] = useState(initial?.presentation ?? "");
	const [active, setActive] = useState(initial?.active ?? true);
	// Off until the person ticks it: being found is their choice, never a default.
	const [findable, setFindable] = useState(initial?.findable ?? false);
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);

	const parsed = locumProfileSchema.safeParse({
		basePlaceId: town.town?.id ?? null,
		travelRadiusKm: /^\d+$/.test(radius.trim()) ? Number(radius) : Number.NaN,
		software: software
			.split(",")
			.map((name) => name.trim())
			.filter(Boolean),
		phone: phone.trim() || null,
		presentation,
		active,
		findable,
	});
	const invalid = new Set(parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]));
	if (!town.town && town.text !== "") invalid.add("basePlaceId");
	const wrong = (field: string) => submitted && invalid.has(field);

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setResult(null);
		if (!parsed.success || invalid.size > 0) {
			focusInvalid();
			return;
		}
		save.mutate(parsed.data, {
			onSuccess: () => {
				setResult({ tone: "success", text: t("saved") });
				void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
			},
			onError: (error) => setResult({ tone: "error", text: errorText(error) }),
		});
	};

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-6">
				<div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
					<TownField
						label={t("town")}
						description={t("townHint")}
						errorMessage={t("townInvalid")}
						isInvalid={wrong("basePlaceId")}
						initial={initial?.town ?? null}
						onChange={setTown}
					/>
					<TextField
						label={t("radius")}
						value={radius}
						onChange={setRadius}
						inputMode="numeric"
						maxLength={3}
						isInvalid={wrong("travelRadiusKm")}
						errorMessage={t("radiusInvalid", {
							min: LOCUM_FIELDS.radiusMin,
							max: LOCUM_FIELDS.radiusMax,
						})}
					/>
				</div>
				<TextField
					label={t("software")}
					description={t("softwareHint", { count: LOCUM_FIELDS.softwareCount })}
					value={software}
					onChange={setSoftware}
					isInvalid={wrong("software")}
					errorMessage={t("softwareInvalid", {
						count: LOCUM_FIELDS.softwareCount,
						max: LOCUM_FIELDS.software,
					})}
				/>
				<TextField
					label={t("phone")}
					description={t("phoneHint")}
					type="tel"
					autoComplete="tel"
					value={phone}
					onChange={setPhone}
					maxLength={20}
					isInvalid={wrong("phone")}
					errorMessage={t("phoneInvalid")}
				/>
				<TextAreaField
					label={t("presentation")}
					description={t("presentationHint")}
					value={presentation}
					onChange={setPresentation}
					maxLength={LOCUM_FIELDS.presentation}
					rows={5}
					isInvalid={wrong("presentation")}
					errorMessage={t("textInvalid")}
				/>
				<div className="flex flex-col gap-1">
					<Checkbox isSelected={active} onChange={setActive}>
						{t("active")}
					</Checkbox>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("activeHint")}</p>
				</div>
				<div className="flex flex-col gap-1">
					<Checkbox isSelected={findable} onChange={setFindable}>
						{t("findable")}
					</Checkbox>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("findableHint")}</p>
				</div>
				<div>
					<Button
						intent="stamp"
						type="submit"
						isPending={save.isPending}
						pendingLabel={t("saving")}
					>
						{initial ? t("save") : t("activate")}
					</Button>
				</div>
				<ActionStatus result={result} />
			</Form>
		</div>
	);
}
