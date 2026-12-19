"use client";

import { type DeclaredSpecialty, type HideableField, LIMITS } from "@apercura/core";
import { hasAgreementFacts, hasBillingSectors } from "@apercura/core/taxonomy";
import { Checkbox, Form, Notice, Switch, TextAreaField, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link, useRouter } from "~/i18n/navigation";
import type { OwnerContent } from "~/lib/owner-content";
import { type ProfileInput, profileInputSchema } from "~/lib/profile-schema";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EditorFees, type FeeRow } from "./editor/editor-fees";
import { EditorLanguages } from "./editor/editor-languages";
import { EditorPhoto } from "./editor/editor-photo";
import { EditorPreview } from "./editor/editor-preview";
import { EditorRemove } from "./editor/editor-remove";
import { EditorSaveBar } from "./editor/editor-save-bar";
import { EditorSection, issueKey, toNumber } from "./editor/editor-section";
import { EditorSites } from "./editor/editor-sites";
import { EditorSpecialties } from "./editor/editor-specialties";
import type { PreviewIdentity } from "./page-preview";

type EditorData = inferRouterOutputs<AppRouter>["profile"]["get"];

/**
 * The structured page editor with its live preview. Every field is plain
 * text or a choice; per-field and per-place visibility switches; saving
 * publishes to the public page at once (after the onboarding's first publish).
 */
export function PageEditor({
	organizationId,
	data,
	identity,
	canRemovePage,
}: {
	organizationId: string;
	data: EditorData;
	identity: PreviewIdentity;
	canRemovePage: boolean;
}) {
	const t = useTranslations("Editor");
	const locale = toLocale(useLocale());
	const tProfile = useTranslations("Profile");
	const router = useRouter();
	const trpc = useTRPC();
	const keys = useRef(0);
	const nextKey = () => {
		keys.current += 1;
		return keys.current;
	};

	const initial = data.profile;
	// Physicians state a sector and OPTAM; the other professions only whether they are contracted.
	const sectors = hasBillingSectors(data.practitioner.professionCode);
	// A French profession no Ameli code matches (osteopaths, dietitians…) states no agreement.
	const agreement =
		data.practitioner.country !== "FR" || hasAgreementFacts(data.practitioner.professionCode);
	const [headline, setHeadline] = useState(initial.headline ?? "");
	const [bio, setBio] = useState(initial.bio ?? "");
	const [languages, setLanguages] = useState<string[]>(initial.languages);
	const [billingSector, setBillingSector] = useState<string | null>(initial.billingSector);
	const [optam, setOptam] = useState<string>(initial.optam ?? "none");
	const [carteVitale, setCarteVitale] = useState<string>(
		initial.carteVitale === true ? "yes" : initial.carteVitale === false ? "no" : "unknown",
	);
	const [fees, setFees] = useState<FeeRow[]>(() =>
		initial.fees.items.map((item) => ({
			key: nextKey(),
			label: item.label,
			amount: String(item.amount),
			maxAmount: item.maxAmount ? String(item.maxAmount) : "",
		})),
	);
	const [feesNote, setFeesNote] = useState(initial.fees.note ?? "");
	const [payments, setPayments] = useState<string[]>(initial.paymentMethods);
	const [access, setAccess] = useState(initial.accessibility);
	const [website, setWebsite] = useState(initial.website ?? "");
	const [showPhone, setShowPhone] = useState(initial.showPhone);
	const [hiddenFields, setHiddenFields] = useState<string[]>(initial.hiddenFields);
	const [expertises, setExpertises] = useState<DeclaredSpecialty[]>(initial.expertises);
	const [photoUrl, setPhotoUrl] = useState<string | null>(data.photo?.url ?? null);
	const [sites, setSites] = useState(data.sites);
	const [issues, setIssues] = useState<Record<string, string>>({});
	const [saved, setSaved] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	const draft: ProfileInput = useMemo(
		() => ({
			headline: headline || null,
			bio: bio || null,
			languages: languages as ProfileInput["languages"],
			billingSector: (billingSector as ProfileInput["billingSector"]) ?? null,
			optam: optam === "none" ? null : (optam as ProfileInput["optam"]),
			carteVitale: carteVitale === "yes" ? true : carteVitale === "no" ? false : null,
			fees: {
				items: fees
					.filter((row) => row.label.trim() || row.amount.trim())
					.map((row) => ({
						label: row.label,
						amount: toNumber(row.amount),
						maxAmount: row.maxAmount.trim() ? toNumber(row.maxAmount) : null,
					})),
				note: feesNote || null,
			},
			paymentMethods: payments as ProfileInput["paymentMethods"],
			accessibility: access,
			website: website || null,
			showPhone,
			hiddenFields: hiddenFields as ProfileInput["hiddenFields"],
			expertises,
		}),
		[
			headline,
			bio,
			languages,
			billingSector,
			optam,
			carteVitale,
			fees,
			feesNote,
			payments,
			access,
			website,
			showPhone,
			hiddenFields,
			expertises,
		],
	);

	const preview: OwnerContent = {
		photoUrl,
		headline: draft.headline?.trim() || null,
		bio: draft.bio?.trim() || null,
		languages,
		website: draft.website?.trim()
			? /^https?:\/\//i.test(website)
				? website
				: `https://${website.trim()}`
			: null,
		accessibility: access,
		billing: {
			sector: billingSector,
			optam: draft.optam ?? null,
			carteVitale: draft.carteVitale ?? null,
			source: billingSector || draft.optam || draft.carteVitale !== null ? "owner" : null,
		},
		fees: {
			items: draft.fees.items.filter((item) => item.label.trim() && Number.isFinite(item.amount)),
			note: draft.fees.note,
		},
		paymentMethods: payments,
		showPhone,
	};

	// What the server last saved: the preview says "not saved yet" only while the draft differs.
	const [savedDraft, setSavedDraft] = useState(() => JSON.stringify(draft));
	const dirty = JSON.stringify(draft) !== savedDraft;
	const save = useMutation(
		trpc.profile.save.mutationOptions({
			onSuccess: (_result, variables) => {
				setSavedDraft(JSON.stringify(variables.profile));
				setSaved(true);
				setFailure(null);
				router.refresh();
			},
			onError: () => setFailure("generic"),
		}),
	);

	// Editing clears the previous round of validation messages (a field marked
	// invalid would otherwise block the native form submission).
	useEffect(() => {
		void draft;
		setIssues((current) => (Object.keys(current).length > 0 ? {} : current));
		setFailure((current) => (current === "invalid" ? null : current));
	}, [draft]);

	// The server's list is the truth after every refresh.
	useEffect(() => {
		setSites(data.sites);
	}, [data.sites]);

	const onSave = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setSaved(false);
		const parsed = profileInputSchema.safeParse(draft);
		if (!parsed.success) {
			const next: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const path = issue.path.join(".");
				next[path] ??= issue.message;
			}
			setIssues(next);
			setFailure("invalid");
			return;
		}
		setIssues({});
		save.mutate({ organizationId, profile: draft });
	};

	const issue = (path: string) => {
		const code = issues[path];
		if (!code) return undefined;
		return t(issueKey(code) as never);
	};

	const visibility = (field: HideableField, label: string) => (
		<Switch
			isSelected={!hiddenFields.includes(field)}
			onChange={(shown) =>
				setHiddenFields((current) =>
					shown ? current.filter((item) => item !== field) : [...new Set([...current, field])],
				)
			}
			aria-label={t("visibility.label", { field: label })}
		>
			<span className="text-meta">{t("visibility.shown")}</span>
		</Switch>
	);

	const bookingMissing = data.booking.blockers.filter(
		(blocker) => blocker === "fees" || blocker === "paymentMethods",
	);

	return (
		<div className="grid gap-12 lg:grid-cols-12">
			<div className="flex min-w-0 flex-col gap-10 lg:col-span-7">
				<p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-body">
					<Link
						href={{ pathname: "/praticien/[slug]", params: { slug: data.practitioner.slug } }}
						// The page lives in its own market: a French one opens under France from `/ie`.
						locale={practitionerPageLocale(data.practitioner.country, locale)}
						className="link"
					>
						{t("viewPublic")}
					</Link>
					<a href="#apercu" className="link lg:hidden">
						{t("jumpToPreview")}
					</a>
				</p>
				{data.removedByOwner ? (
					<Notice tone="info" title={t("removed.title")}>
						{t("removed.body")}
					</Notice>
				) : null}
				{data.publishedAt ? null : (
					<Notice tone="info" title={t("unpublished.title")} role="none">
						<Link href="/pro/bienvenue" className="link">
							{t("unpublished.link")}
						</Link>
					</Notice>
				)}

				<EditorPhoto
					organizationId={organizationId}
					photoUrl={photoUrl}
					onPhotoUrl={setPhotoUrl}
					onFailure={setFailure}
					visibility={visibility("photo", t("photo.title"))}
				/>

				<Form onSubmit={onSave} className="flex flex-col gap-10" aria-label={t("formLabel")}>
					<EditorSection
						id="editor-presentation"
						title={t("presentation.title")}
						lead={t("presentation.lead")}
					>
						<div className="flex flex-col gap-2">
							<div className="flex justify-end">
								{visibility("headline", t("presentation.headline"))}
							</div>
							<TextField
								label={t("presentation.headline")}
								description={t("presentation.headlineHint", { max: LIMITS.headline })}
								value={headline}
								onChange={setHeadline}
								maxLength={LIMITS.headline}
								isInvalid={Boolean(issue("headline"))}
								errorMessage={issue("headline")}
							/>
						</div>
						<div className="flex flex-col gap-2">
							<div className="flex justify-end">{visibility("bio", t("presentation.bio"))}</div>
							<TextAreaField
								label={t("presentation.bio")}
								description={t("presentation.bioHint", { max: LIMITS.bio })}
								value={bio}
								onChange={setBio}
								maxLength={LIMITS.bio}
								rows={8}
								isInvalid={Boolean(issue("bio"))}
								errorMessage={issue("bio")}
							/>
						</div>
					</EditorSection>

					<EditorSpecialties
						professionCode={
							data.practitioner.country === "FR" ? data.practitioner.professionCode : ""
						}
						expertises={expertises}
						onExpertises={setExpertises}
					/>

					<EditorLanguages
						languages={languages}
						onLanguages={setLanguages}
						visibility={visibility("languages", t("languages.title"))}
					/>

					<EditorFees
						sectors={sectors}
						agreement={agreement}
						ameli={Boolean(data.ameli)}
						bookingMissing={bookingMissing.length > 0}
						billingSector={billingSector}
						onBillingSector={setBillingSector}
						optam={optam}
						onOptam={setOptam}
						carteVitale={carteVitale}
						onCarteVitale={setCarteVitale}
						fees={fees}
						onFees={setFees}
						newFeeKey={nextKey}
						feesNote={feesNote}
						onFeesNote={setFeesNote}
						payments={payments}
						onPayments={setPayments}
						issue={issue}
					/>

					<EditorSection
						id="editor-access"
						title={t("access.title")}
						aside={visibility("accessibility", t("access.title"))}
					>
						<div className="flex flex-col">
							{(["stepFree", "lift", "parking"] as const).map((key) => (
								<Checkbox
									key={key}
									isSelected={access[key] === true}
									onChange={(selected) =>
										setAccess((current) => ({ ...current, [key]: selected ? true : null }))
									}
								>
									{tProfile(`accessibility.${key}`)}
								</Checkbox>
							))}
						</div>
						<TextField
							label={t("access.notes")}
							description={t("access.notesHint")}
							value={access.notes ?? ""}
							onChange={(value) => setAccess((current) => ({ ...current, notes: value || null }))}
							maxLength={LIMITS.accessibilityNotes}
							isInvalid={Boolean(issue("accessibility.notes"))}
							errorMessage={issue("accessibility.notes")}
						/>
					</EditorSection>

					<EditorSection id="editor-contact" title={t("contact.title")}>
						<div className="flex flex-col gap-2">
							<div className="flex justify-end">{visibility("website", t("contact.website"))}</div>
							<TextField
								label={t("contact.website")}
								description={t("contact.websiteHint")}
								type="url"
								inputMode="url"
								value={website}
								onChange={setWebsite}
								maxLength={LIMITS.website}
								isInvalid={Boolean(issue("website"))}
								errorMessage={issue("website")}
							/>
						</div>
						<Switch isSelected={showPhone} onChange={setShowPhone}>
							{t("contact.showPhone")}
						</Switch>
						<p className="-mt-3 text-meta text-ink-muted">{t("contact.showPhoneHint")}</p>
					</EditorSection>

					<EditorSaveBar
						failure={failure}
						saved={saved}
						published={Boolean(data.publishedAt)}
						updatedAt={data.updatedAt}
						isPending={save.isPending}
					/>
				</Form>

				<EditorSites
					organizationId={organizationId}
					sites={sites}
					serverSites={data.sites}
					onSites={setSites}
					onFailure={setFailure}
				/>

				{canRemovePage ? (
					<EditorRemove
						organizationId={organizationId}
						nationalId={data.practitioner.nationalId}
						removed={data.removedByOwner}
					/>
				) : null}
			</div>

			<EditorPreview
				dirty={dirty}
				identity={identity}
				content={preview}
				hiddenFields={hiddenFields}
				sites={sites}
				sectors={sectors}
			/>
		</div>
	);
}
