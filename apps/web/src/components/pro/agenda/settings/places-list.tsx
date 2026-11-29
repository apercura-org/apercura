"use client";

import { Badge, Button, buttonClass, EmptyState, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import type { Calendar, Overview } from "./settings-shared";

/**
 * The practice's places: each with its address and time zone, then its agenda's state and the
 * choice of the place to set up, or the button that creates its agenda from the presets.
 */
export function PlacesList({
	organizationId,
	data,
	current,
	onSelect,
	onCreated,
}: {
	organizationId: string;
	data: Overview;
	/** The calendar being set up. */
	current: Calendar | null;
	onSelect: (calendarId: string) => void;
	onCreated: () => Promise<unknown>;
}) {
	const t = useTranslations("Agenda.settings");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const locale = useLocale();
	const trpc = useTRPC();
	const create = useMutation(trpc.calendar.create.mutationOptions());
	const [problem, setProblem] = useState<string | null>(null);

	if (data.sites.length === 0) {
		return (
			<EmptyState
				title={t("places.heading")}
				description={t("places.none")}
				headingLevel={3}
				action={
					<Link href={PRO_ROUTES.pageEditor} className={buttonClass("ink")}>
						{t("places.addPlace")}
					</Link>
				}
			/>
		);
	}

	return (
		<>
			<ul className="flex flex-col gap-6">
				{data.sites.map((site) => {
					const existing = data.calendars.find((item) => item.siteId === site.siteId);
					const isCurrent = existing !== undefined && existing.id === current?.id;
					return (
						<li key={site.siteId} className="flex flex-wrap items-center justify-between gap-4">
							<span className="flex flex-col gap-0.5">
								<span className="font-display text-body font-semibold text-ink">
									{site.name ?? site.addressLine ?? tCommon("placeLabel")}
								</span>
								<span className="text-meta text-ink">
									{[site.addressLine, [site.postcode, site.placeName].filter(Boolean).join(" ")]
										.filter(Boolean)
										.join(", ")}
								</span>
								<span className="text-meta text-ink-muted">
									{site.timeZone
										? t("places.timeZone", { zone: site.timeZone })
										: t("places.noZone")}
								</span>
							</span>
							{existing ? (
								<span className="flex flex-wrap items-center gap-3">
									<Badge>
										{t(`gate.status.${existing.status as "draft" | "open" | "paused"}`)}
									</Badge>
									{data.calendars.length > 1 ? (
										<Button
											intent={isCurrent ? "ink" : "quiet"}
											aria-pressed={isCurrent}
											onPress={() => onSelect(existing.id)}
										>
											{t("places.choose")}
										</Button>
									) : null}
								</span>
							) : site.timeZone ? (
								<span className="flex max-w-md flex-col items-start gap-2">
									<Button
										intent="ink"
										isPending={create.isPending && create.variables?.siteId === site.siteId}
										onPress={() => {
											setProblem(null);
											create.mutate(
												{
													organizationId,
													practitionerId: data.practitionerId,
													siteId: site.siteId,
													withPresets: true,
													locale,
												},
												{
													onSuccess: (created) => {
														onSelect(created.id);
														void onCreated();
													},
													onError: () => setProblem(tCommon("failed")),
												},
											);
										}}
									>
										{t("places.create")}
									</Button>
									{data.presets.length > 0 ? (
										<span className="text-meta text-ink-muted">
											{t("places.presetsNote", {
												names: format.list(
													data.presets.map((preset) =>
														t("places.presetItem", {
															name: preset.name,
															minutes: preset.durationMin,
														}),
													),
													{ type: "unit" },
												),
											})}
										</span>
									) : null}
								</span>
							) : null}
						</li>
					);
				})}
			</ul>
			{problem ? <Notice tone="error">{problem}</Notice> : null}
		</>
	);
}
