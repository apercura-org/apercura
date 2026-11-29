"use client";

import { LIMITS } from "@apercura/core";
import { Badge, Button, Form, Switch, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { type Dispatch, type FormEvent, type SetStateAction, useEffect, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { ownerSiteSchema } from "~/lib/profile-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EditorSection, issueKey } from "./editor-section";

export type EditorSite = inferRouterOutputs<AppRouter>["profile"]["get"]["sites"][number];

const EMPTY_SITE = { name: "", addressLine: "", postcode: "", city: "", phone: "" };

/**
 * The places of practice: each one shown or hidden on the page (the registry's places stay,
 * hidden at most), the owner's own places removable, and a form to add one.
 */
export function EditorSites({
	organizationId,
	sites,
	serverSites,
	onSites,
	onFailure,
}: {
	organizationId: string;
	sites: EditorSite[];
	/** The server's list, restored when a change is refused. */
	serverSites: EditorSite[];
	onSites: Dispatch<SetStateAction<EditorSite[]>>;
	onFailure: (failure: string | null) => void;
}) {
	const t = useTranslations("Editor");
	const router = useRouter();
	const trpc = useTRPC();
	const [newSite, setNewSite] = useState(EMPTY_SITE);
	const [siteIssues, setSiteIssues] = useState<Record<string, string>>({});
	const toggleSite = useMutation(
		trpc.profile.setSiteHidden.mutationOptions({
			onError: (error) => {
				onFailure(error.message === "LAST_SITE" ? "lastSite" : "generic");
				onSites(serverSites);
			},
			onSuccess: () => router.refresh(),
		}),
	);
	const addSite = useMutation(
		trpc.profile.addSite.mutationOptions({
			onSuccess: () => {
				setNewSite(EMPTY_SITE);
				onFailure(null);
				router.refresh();
			},
			onError: (error) =>
				onFailure(
					error.message === "UNKNOWN_PLACE"
						? "unknownPlace"
						: error.message === "BAD_PHONE"
							? "badPhone"
							: "generic",
				),
		}),
	);
	const removeSite = useMutation(
		trpc.profile.removeSite.mutationOptions({ onSuccess: () => router.refresh() }),
	);

	// Editing clears the previous round of validation messages.
	useEffect(() => {
		void newSite;
		setSiteIssues((current) => (Object.keys(current).length > 0 ? {} : current));
	}, [newSite]);

	const onAddSite = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const parsed = ownerSiteSchema.safeParse({ ...newSite, phone: newSite.phone || null });
		if (!parsed.success) {
			const next: Record<string, string> = {};
			for (const item of parsed.error.issues) next[item.path.join(".")] ??= item.message;
			setSiteIssues(next);
			return;
		}
		setSiteIssues({});
		addSite.mutate({ organizationId, site: { ...newSite, phone: newSite.phone || null } });
	};

	const fieldIssue = (field: keyof typeof EMPTY_SITE) => {
		const code = siteIssues[field];
		return code ? t(issueKey(code) as never) : undefined;
	};
	const set = (field: keyof typeof EMPTY_SITE) => (value: string) =>
		setNewSite((current) => ({ ...current, [field]: value }));

	return (
		<EditorSection id="editor-sites" title={t("sites.title")} lead={t("sites.lead")}>
			<ul className="flex flex-col gap-4">
				{sites.map((site) => (
					<li
						key={site.activityId}
						className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
					>
						<div className="flex min-w-0 flex-col">
							<span className="font-display text-body font-semibold text-ink">
								{site.name ?? t("sites.unnamed")}
								{site.source === "owner" ? (
									<span className="ms-2 align-middle">
										<Badge>{t("sites.added")}</Badge>
									</span>
								) : null}
							</span>
							<span className="text-meta text-ink-muted">
								{[site.addressLine, [site.postcode, site.placeName].filter(Boolean).join(" ")]
									.filter(Boolean)
									.join(", ")}
							</span>
						</div>
						<div className="flex flex-wrap items-center gap-3">
							<Switch
								isSelected={!site.hidden}
								isDisabled={toggleSite.isPending}
								onChange={(shown) => {
									onFailure(null);
									onSites((current) =>
										current.map((item) =>
											item.activityId === site.activityId ? { ...item, hidden: !shown } : item,
										),
									);
									toggleSite.mutate({
										organizationId,
										activityId: site.activityId,
										hidden: !shown,
									});
								}}
								aria-label={t("sites.shownNamed", { name: site.name ?? t("sites.unnamed") })}
							>
								<span className="text-meta">{t("visibility.shown")}</span>
							</Switch>
							{site.source === "owner" ? (
								<Button
									intent="quiet"
									isDisabled={removeSite.isPending}
									onPress={() => removeSite.mutate({ organizationId, activityId: site.activityId })}
								>
									{t("sites.remove")}
								</Button>
							) : null}
						</div>
					</li>
				))}
			</ul>
			<p className="text-meta text-ink-muted">{t("sites.registryNote")}</p>
			<Form
				onSubmit={onAddSite}
				className="flex flex-col gap-4 pt-4"
				aria-labelledby="editor-add-site"
			>
				<h3 id="editor-add-site" className="type-subtitle text-ink">
					{t("sites.addTitle")}
				</h3>
				<TextField
					label={t("sites.name")}
					value={newSite.name}
					onChange={set("name")}
					maxLength={LIMITS.siteName}
					isRequired
					isInvalid={Boolean(siteIssues.name)}
					errorMessage={fieldIssue("name")}
				/>
				<TextField
					label={t("sites.address")}
					value={newSite.addressLine}
					onChange={set("addressLine")}
					maxLength={LIMITS.addressLine}
					isRequired
					autoComplete="street-address"
					isInvalid={Boolean(siteIssues.addressLine)}
					errorMessage={fieldIssue("addressLine")}
				/>
				<div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
					<TextField
						label={t("sites.postcode")}
						value={newSite.postcode}
						onChange={set("postcode")}
						inputMode="numeric"
						maxLength={5}
						isRequired
						autoComplete="postal-code"
						inputClassName="tabular"
						isInvalid={Boolean(siteIssues.postcode)}
						errorMessage={fieldIssue("postcode")}
					/>
					<TextField
						label={t("sites.city")}
						value={newSite.city}
						onChange={set("city")}
						maxLength={80}
						isRequired
						autoComplete="address-level2"
						isInvalid={Boolean(siteIssues.city)}
						errorMessage={fieldIssue("city")}
					/>
				</div>
				<TextField
					label={t("sites.phone")}
					description={t("sites.phoneHint")}
					type="tel"
					value={newSite.phone}
					onChange={set("phone")}
					maxLength={20}
					autoComplete="tel"
				/>
				<div>
					<Button
						type="submit"
						intent="ink"
						isPending={addSite.isPending}
						pendingLabel={t("pending")}
					>
						{t("sites.add")}
					</Button>
				</div>
			</Form>
		</EditorSection>
	);
}
