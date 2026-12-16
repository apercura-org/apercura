"use client";

import { TERRITORY_LIMITS } from "@apercura/core/territories";
import { Button, Form, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { territorySetupSchema } from "~/lib/territory-schema";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { useFieldErrors, useTerritoryError } from "./use-territory-error";

/** The name, the address and the places of a territory: a new one, or one that exists. */
export function AdminTerritoryForm({
	territory,
}: {
	/** None: the form creates one. */
	territory?: { id: string; name: string; slug: string; slugLocked: boolean; places: string };
}) {
	const t = useTranslations("Territories.admin");
	const router = useRouter();
	const trpc = useTRPC();
	const refusal = useTerritoryError();
	const fieldErrors = useFieldErrors();
	const { form, focusInvalid } = useFocusInvalid();
	const [name, setName] = useState(territory?.name ?? "");
	const [slug, setSlug] = useState(territory?.slug ?? "");
	const [places, setPlaces] = useState(territory?.places ?? "");
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const onError = (error: unknown) => setResult({ tone: "error", text: refusal(error) });
	const create = useMutation(
		trpc.territories.create.mutationOptions({
			onSuccess: ({ id }) =>
				router.push({ pathname: "/pro/admin/territoires/[id]", params: { id } }),
			onError,
		}),
	);
	const update = useMutation(
		trpc.territories.update.mutationOptions({
			onSuccess: () => {
				setResult({ tone: "success", text: t("saved") });
				router.refresh();
			},
			onError,
		}),
	);
	const parsed = territorySetupSchema.safeParse({ name, slug, places });
	const errors = submitted && !parsed.success ? fieldErrors(parsed.error) : {};

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setResult(null);
		if (!parsed.success) {
			focusInvalid();
			return;
		}
		if (territory) update.mutate({ territoryId: territory.id, setup: parsed.data });
		else create.mutate(parsed.data);
	};

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-2xl gap-5">
				<TextField
					label={t("name")}
					description={t("nameHint")}
					value={name}
					onChange={setName}
					isRequired
					isInvalid={errors.name !== undefined}
					errorMessage={errors.name}
				/>
				<TextField
					label={t("slug")}
					description={t(territory?.slugLocked ? "slugLocked" : "slugHint")}
					value={slug}
					onChange={setSlug}
					isRequired
					isReadOnly={territory?.slugLocked}
					isInvalid={errors.slug !== undefined}
					errorMessage={errors.slug}
				/>
				<TextAreaField
					label={t("places")}
					description={t("placesHint", { max: TERRITORY_LIMITS.places })}
					value={places}
					onChange={setPlaces}
					rows={5}
					isInvalid={errors.places !== undefined}
					errorMessage={errors.places}
				/>
				<div>
					<Button
						type="submit"
						intent={territory ? "ink" : "stamp"}
						isPending={create.isPending || update.isPending}
						pendingLabel={t("pending")}
					>
						{territory ? t("save") : t("create")}
					</Button>
				</div>
				<ActionStatus result={result} />
			</Form>
		</div>
	);
}
