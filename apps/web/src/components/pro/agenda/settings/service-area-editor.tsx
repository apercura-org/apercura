"use client";

import { Button, ComboBox, ListBoxItem, TextField } from "@apercura/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, errorCode } from "../agenda-shared";
import { type AreaCommune, int } from "./settings-shared";

/**
 * The communes a home visit serves: added one by one (name, postcode or INSEE code) or all at
 * once within a radius of the practice, then trimmed. Saved with the type.
 */
export function ServiceAreaEditor({
	organizationId,
	calendarId,
	headingId,
	area,
	onChange,
}: {
	organizationId: string;
	calendarId: string;
	headingId: string;
	area: AreaCommune[];
	onChange: (area: AreaCommune[]) => void;
}) {
	const t = useTranslations("Agenda.settings.types");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [input, setInput] = useState("");
	const [query, setQuery] = useState("");
	const [radius, setRadius] = useState("10");
	const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const [around, setAround] = useState(false);
	useEffect(() => {
		const timer = window.setTimeout(() => setQuery(input.trim()), 250);
		return () => window.clearTimeout(timer);
	}, [input]);
	const suggestions = useQuery({
		...trpc.calendar.searchCommunes.queryOptions({ organizationId, q: query }),
		enabled: query.length >= 2,
		staleTime: 60_000,
	});
	const known = new Set(area.map((commune) => commune.code));
	const items = (suggestions.data ?? []).filter((commune) => !known.has(commune.code));
	const radiusValue = int(radius);
	const radiusInvalid = !(radiusValue >= 1 && radiusValue <= 50);

	const add = (communes: AreaCommune[]) => {
		const fresh = communes.filter((commune) => !known.has(commune.code));
		onChange([...area, ...fresh]);
		return fresh.length;
	};

	const addAround = async () => {
		setStatus(null);
		if (radiusInvalid) return;
		setAround(true);
		try {
			const found = await queryClient.fetchQuery(
				trpc.calendar.communesAround.queryOptions({
					organizationId,
					calendarId,
					radiusKm: radiusValue,
				}),
			);
			setStatus({ tone: "success", text: t("areaAdded", { count: add(found) }) });
		} catch (error) {
			setStatus({
				tone: "error",
				text: errorCode(error) === "SITE_NOT_LOCATED" ? t("areaNotLocated") : tCommon("failed"),
			});
		} finally {
			setAround(false);
		}
	};

	return (
		<fieldset aria-labelledby={headingId} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h4 id={headingId} className="font-display text-body font-semibold text-ink">
					{t("area")}
				</h4>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("areaLead")}</p>
			</div>
			{area.length > 0 ? (
				<ul className="flex flex-wrap gap-x-4 gap-y-1">
					{area.map((commune) => (
						<li key={commune.code} className="flex items-center gap-1 text-meta text-ink">
							<span>
								{commune.name}
								{commune.postcodes.length === 1 ? (
									<span className="tabular text-ink-muted"> {commune.postcodes[0]}</span>
								) : null}
							</span>
							<Button
								intent="quiet"
								aria-label={t("areaRemove", { name: commune.name })}
								onPress={() => onChange(area.filter((item) => item.code !== commune.code))}
							>
								×
							</Button>
						</li>
					))}
				</ul>
			) : (
				<p className="text-meta text-ink">{t("areaEmpty")}</p>
			)}
			<div className="grid gap-4 sm:grid-cols-2">
				<ComboBox
					label={t("areaSearch")}
					description={t("areaSearchHint")}
					inputValue={input}
					onInputChange={setInput}
					items={items}
					menuTrigger="input"
					allowsEmptyCollection
					onSelectionChange={(key) => {
						const commune = items.find((item) => item.code === key);
						if (commune) {
							add([commune]);
							setInput("");
						}
					}}
				>
					{(commune) => (
						<ListBoxItem id={commune.code} textValue={commune.name}>
							{[commune.name, commune.postcodes.length === 1 ? commune.postcodes[0] : null]
								.filter(Boolean)
								.join(" ")}
						</ListBoxItem>
					)}
				</ComboBox>
				<div className="flex flex-wrap items-end gap-3">
					<TextField
						label={t("areaRadius")}
						value={radius}
						onChange={setRadius}
						inputMode="numeric"
						isInvalid={radiusInvalid}
						errorMessage={t("invalidRadius")}
						className="w-28"
					/>
					<Button intent="ink" isPending={around} onPress={() => void addAround()}>
						{t("areaAround")}
					</Button>
				</div>
			</div>
			<ActionStatus result={status} className="min-h-0" />
		</fieldset>
	);
}
