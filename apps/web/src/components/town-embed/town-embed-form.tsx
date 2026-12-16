"use client";

import { ComboBox, ListBoxItem, Radio, RadioGroup } from "@apercura/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { CopyField } from "~/components/pro/copy-field";
import type { Locale } from "~/i18n/routing";
import type { WidgetTheme } from "~/lib/widget";
import { TRPCReactProvider, useTRPC } from "~/trpc/client";

// Not ~/lib/widget's own list: its palette would join the scripts the page loads.
const THEMES = ["light", "dark", "auto"] as const satisfies readonly WidgetTheme[];

export interface TownEmbedFormProps {
	locale: Locale;
	/** The languages the market's pages are read in, named in their own. */
	languages: readonly { locale: Locale; tag: string; name: string }[];
}

/** The place a link from its directory page names (`?lieu=`). */
function placeInAddress(): number | null {
	const id = Number(new URLSearchParams(window.location.search).get("lieu"));
	return Number.isInteger(id) && id > 0 ? id : null;
}

function Form({ locale, languages }: TownEmbedFormProps) {
	const t = useTranslations("TownEmbed");
	const tShare = useTranslations("Share");
	const tTheme = useTranslations("Site.theme");
	const tSearch = useTranslations("SearchForm");
	const trpc = useTRPC();
	const [input, setInput] = useState("");
	const [query, setQuery] = useState("");
	const [placeId, setPlaceId] = useState(placeInAddress);
	const [language, setLanguage] = useState(locale);
	// Most sites have a light theme only, whatever their visitor's device prefers.
	const [theme, setTheme] = useState<WidgetTheme>("light");
	useEffect(() => {
		const timer = window.setTimeout(() => setQuery(input.trim()), 250);
		return () => window.clearTimeout(timer);
	}, [input]);
	const typed = query.length >= 2;
	const suggestions = useQuery({
		...trpc.search.where.queryOptions({ q: query, locale }),
		enabled: typed,
		staleTime: 60_000,
	});
	const places = typed ? (suggestions.data?.places ?? []) : [];
	const embed = useQuery({
		...trpc.search.townEmbed.queryOptions({ placeId: placeId ?? 0, locale: language }),
		enabled: placeId !== null,
		staleTime: 60_000,
		// The preview and its controls stay in place while another language is read.
		placeholderData: keepPreviousData,
	});
	const failed = embed.isError || suggestions.isError;
	const shown = placeId === null ? null : embed.data;
	const tag = languages.find((item) => item.locale === language)?.tag;

	return (
		<div className="flex flex-col gap-6">
			<ComboBox
				label={t("form.town")}
				description={t("form.townHint")}
				className="max-w-sm"
				inputValue={input}
				onInputChange={setInput}
				items={places}
				emptyStatus={
					typed && suggestions.isFetching
						? tSearch("searching")
						: typed && suggestions.isSuccess
							? t("form.noTown")
							: undefined
				}
				onSelectionChange={(key) => {
					const place = places.find((item) => String(item.id) === String(key));
					if (place) setPlaceId(place.id);
				}}
			>
				{(place) => (
					<ListBoxItem id={String(place.id)} textValue={place.name}>
						{[
							place.name,
							place.kind === "department" || place.kind === "region"
								? tSearch(place.kind)
								: [place.departmentCode, place.departmentName].filter(Boolean).join(" · "),
						]
							.filter(Boolean)
							.join(", ")}
					</ListBoxItem>
				)}
			</ComboBox>
			<p role="status" className="text-body text-ink empty:hidden">
				{failed ? t("form.failed") : (shown?.title ?? "")}
			</p>
			{shown ? (
				<>
					<div className="flex flex-wrap gap-x-12 gap-y-6">
						<RadioGroup
							label={tTheme("label")}
							value={theme}
							onChange={(value) => setTheme(THEMES.find((item) => item === value) ?? "light")}
						>
							{THEMES.map((value) => (
								<Radio key={value} value={value}>
									{value === "auto" ? tShare("site.themeAuto") : tTheme(value)}
								</Radio>
							))}
						</RadioGroup>
						{languages.length > 1 ? (
							<RadioGroup
								label={t("form.language")}
								value={language}
								onChange={(value) =>
									setLanguage(languages.find((item) => item.locale === value)?.locale ?? locale)
								}
							>
								{languages.map((item) => (
									<Radio key={item.locale} value={item.locale}>
										{item.name}
									</Radio>
								))}
							</RadioGroup>
						) : null}
					</div>
					<div className="flex flex-col gap-2">
						<p className="text-meta text-ink-muted">{tShare("badgePreview")}</p>
						{/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own snippet, every value escaped (~/lib/widget). */}
						<div lang={tag} dangerouslySetInnerHTML={{ __html: shown.frames[theme] }} />
					</div>
					<CopyField
						label={t("form.frameCode")}
						description={tShare("site.hint")}
						value={shown.frames[theme]}
						multiline
					/>
					<CopyField
						label={t("form.linkCode")}
						description={t("form.linkHint")}
						value={shown.link}
						multiline
					/>
				</>
			) : null}
		</div>
	);
}

/** The code `TownEmbed` loads: the form and its API client. */
export default function TownEmbedForm(props: TownEmbedFormProps) {
	return (
		<TRPCReactProvider>
			<Form {...props} />
		</TRPCReactProvider>
	);
}
