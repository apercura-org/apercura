"use client";

import {
	BookletComboField,
	type BookletComboOption,
	type BookletComboSection,
	BookletSearchFrame,
	BookletSelectField,
	buttonClass,
} from "@apercura/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
	MARKET_COUNTRIES,
	type MarketCountry,
	marketOf,
	marketOfSegment,
	marketSegment,
} from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { countSuggestion } from "~/lib/audience-client";
import { pageHrefOf } from "~/lib/page-href";
import { nearMeSlotId, searchFormId } from "~/lib/search-form-id";
import { listingSuggestionHref } from "~/lib/search-who";
import { useTRPC } from "~/trpc/client";
import { NearMeButton } from "./near-me-button";

/** Waits until typing pauses before asking for suggestions. */
function useDebounced(value: string, delay = 180) {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), delay);
		return () => clearTimeout(timer);
	}, [value, delay]);
	return debounced;
}

/** A listing suggested before anything is typed: one of the market's most common. */
export interface PopularListing {
	slug: string;
	label: string;
}

export interface SearchFormProps {
	/** Current query, printed back into the fields. */
	defaultWho?: string;
	defaultWhere?: string;
	/** The place chosen among the places of that name (`lieu`), sent with "Où ?" (#288). */
	defaultPlaceId?: number;
	/** Sent again with the search: only those who take new patients (`nouveaux`). */
	onlyNewPatients?: boolean;
	/** Market the search runs in (the `pays` choice): the page's own by default. */
	defaultMarket?: MarketCountry;
	/** Prefix for input ids, when several searches share a page. */
	idPrefix?: string;
	/**
	 * `false` prints the form alone: the caller wraps it in the `<search>`
	 * landmark and puts the "near me" action under it (the home page, which
	 * hydrates this form later than that action).
	 */
	landmark?: boolean;
	/**
	 * The market's most common listings (`getMarketOverview`, passed by the server page): what
	 * an empty "Qui ?" suggests when it takes the focus.
	 */
	popular?: readonly PopularListing[];
	/** The tighter form of the search bar over the results. */
	compact?: boolean;
	/** The homes' joined, raised bar on the hero band, its fields with their leading icons. */
	hero?: boolean;
	/**
	 * A specialty hub's search: its specialty, submitted as `quoi` without a field of its own,
	 * and no country choice. Only "Où ?" is asked.
	 */
	fixedWho?: string;
	/**
	 * Fields whose text the visitor typed into the plain form before this one loaded
	 * (`DeferredSearchForm`): their suggestions are fetched at once, as if just typed (#159).
	 */
	typed?: { who?: boolean; where?: boolean };
}

/**
 * The booklet search ("Qui ?" / "Où ?" / the country) with suggestions and "near me". The
 * fields are plain inputs of a GET form to `/recherche`: without JavaScript the
 * form submits exactly the same text; with it, suggestions come from tRPC, the places from
 * the country chosen. Another country moves the search to its market (`pays`, read by
 * `searchRedirect`).
 *
 * A suggestion of "Qui ?" leads straight to its page: a listing to its hub, or with a place in
 * "Où ?" to the search that redirects to its listing page there (`listingSuggestionHref`), an
 * establishment or a practitioner to theirs. A place fills "Où ?" and hands the focus to the
 * search button.
 */
export function SearchForm({
	defaultWho = "",
	defaultWhere = "",
	defaultMarket,
	idPrefix = "search",
	landmark = true,
	popular = [],
	compact = false,
	hero = false,
	fixedWho,
	typed,
	defaultPlaceId,
	onlyNewPatients = false,
}: SearchFormProps) {
	const locale = useLocale() as Locale;
	const t = useTranslations("Search");
	const tForm = useTranslations("SearchForm");
	const tTaxonomy = useTranslations("taxonomy");
	const trpc = useTRPC();
	const router = useRouter();
	const formId = searchFormId(idPrefix);

	const [who, setWho] = useState(defaultWho);
	const [where, setWhere] = useState(defaultWhere);
	// The place a suggestion of "Où ?" named (`lieu`): the search keeps it among the places of its
	// name while "Où ?" still bears that name (the server checks), in any market (#288).
	const [placeId, setPlaceId] = useState<number | undefined>(defaultPlaceId);
	const [market, setMarket] = useState<MarketCountry>(defaultMarket ?? marketOf(locale));
	// A country chosen before hydration: the select shows it, the state does not (#159).
	useEffect(() => {
		const chosen = document.getElementById(`${idPrefix}-pays`);
		if (chosen instanceof HTMLSelectElement) {
			setMarket((current) => marketOfSegment(chosen.value) ?? current);
		}
	}, [idPrefix]);
	// Suggestions are fetched only once the visitor types, never for the printed-back query.
	const [touched, setTouched] = useState({
		who: Boolean(typed?.who),
		where: Boolean(typed?.where),
	});
	const whoQuery = useDebounced(who.trim());
	const whereQuery = useDebounced(where.trim());
	const otherMarket = market === marketOf(locale) ? {} : { market };

	const whoResults = useQuery({
		...trpc.search.who.queryOptions({ q: whoQuery, locale, ...otherMarket }),
		enabled: touched.who && whoQuery.length >= 1 && whoQuery.length <= 80,
		placeholderData: keepPreviousData,
		staleTime: 60_000,
		retry: false,
	});
	const whereResults = useQuery({
		...trpc.search.where.queryOptions({ q: whereQuery, locale, ...otherMarket }),
		enabled: touched.where && whereQuery.length >= 2 && whereQuery.length <= 80,
		placeholderData: keepPreviousData,
		staleTime: 60_000,
		retry: false,
	});

	// Dynamic keys: codes and slugs come from the database.
	const label = (key: string, values?: Record<string, string>) =>
		tTaxonomy.has(key as never) ? tTaxonomy(key as never, values as never) : null;

	/** A page, as the link a suggestion carries, in this locale. */
	const pathOf = (href: Href) => getPathname({ href, locale });
	const listingHref = (slug: string, text: string, hub: boolean) =>
		pathOf(listingSuggestionHref({ slug, label: text, hub, where, placeId, market, locale }));

	const popularSections: BookletComboSection[] =
		market === marketOf(locale) && popular.length > 0
			? [
					{
						id: "listings",
						title: tForm("popularSpecialties"),
						options: popular.map((listing) => ({
							id: `listing:${listing.slug}`,
							label: listing.label,
							textValue: listing.label,
							href: listingHref(listing.slug, listing.label, true),
						})),
					},
				]
			: [];

	const typedSections = (data: NonNullable<typeof whoResults.data>): BookletComboSection[] => [
		{
			id: "listings",
			title: tForm("specialties"),
			options: data.listings.map((listing) => ({
				id: `listing:${listing.slug}`,
				label: listing.label,
				textValue: listing.label,
				href: listingHref(listing.slug, listing.label, listing.hub),
			})),
		},
		{
			id: "establishments",
			title: tForm("establishments"),
			options: data.establishments.map((place) => ({
				id: `establishment:${place.slug}`,
				label: place.name,
				textValue: place.name,
				detail:
					[
						// A French establishment of FINESS+ by its kind ("Pharmacie", #323).
						(place.listingSlug ? label(`profession.${place.listingSlug}`) : null) ??
							label(`practiceKind.${place.kind}`, { gender: "other" }),
						place.placeName,
					]
						.filter(Boolean)
						.join(" · ") || undefined,
				// An institution's own page (a Croatian pharmacy, `/hr/ustanova/…`, #350) by its route.
				href: pathOf(
					place.page === "practitioner"
						? pageHrefOf(place)
						: { pathname: "/etablissement/[slug]", params: { slug: place.slug } },
				),
			})),
		},
		{
			id: "practitioners",
			title: tForm("practitioners"),
			options: data.practitioners.map((person) => {
				const title = person.titleCode ? label(`title.${person.titleCode}`) : null;
				const name = [title, person.firstName, person.lastName].filter(Boolean).join(" ");
				const occupation = person.listingSlug
					? label(`listing.${person.listingSlug}`, {
							gender: person.civilityCode === "MME" ? "female" : "other",
						})
					: null;
				return {
					id: `practitioner:${person.slug}`,
					label: name,
					textValue: name,
					detail: [occupation, person.placeName].filter(Boolean).join(" · ") || undefined,
					href: pathOf(pageHrefOf(person)),
				};
			}),
		},
	];

	// Before anything is typed, the market's most common listings; then what the text matches.
	const whoSections: BookletComboSection[] =
		who.trim().length === 0
			? popularSections
			: whoResults.data
				? typedSections(whoResults.data)
				: [];

	const whereSections: BookletComboSection[] =
		where.trim().length < 2 || !whereResults.data
			? []
			: [
					{
						id: "places",
						title: tForm("places"),
						options: [
							// A postcode and its town ("20144 Hamburg"), searched as written: the search
							// reads the postcode and lists what is nearest it (#366).
							...whereResults.data.postcodes.map((postcode) => {
								const text = [postcode.code, postcode.town].filter(Boolean).join(" ");
								return { id: `postcode:${postcode.code}`, label: text, textValue: text };
							}),
							...whereResults.data.places.map((place) => ({
								id: `place:${place.id}`,
								label: place.alias ?? place.name,
								// Another name is searched as typed: it finds its place ("Tallaght").
								textValue: place.alias
									? place.alias
									: place.departmentCode
										? `${place.name} (${place.departmentCode})`
										: place.name,
								detail:
									place.kind === "department"
										? tForm("department")
										: place.kind === "region"
											? tForm("region")
											: [
													place.alias ? place.name : null,
													place.departmentCode,
													place.departmentName,
												]
													.filter(Boolean)
													.join(" · "),
							})),
						],
					},
				];

	/** What the open slip says while it has no rows: still loading, or nothing matches. */
	const status = (typed: string, settled: string, fetching: boolean, minLength: number) => {
		if (typed.length < minLength) return undefined;
		return typed !== settled || fetching ? tForm("searching") : tForm("noSuggestion");
	};
	const whoStatus = touched.who
		? status(who.trim(), whoQuery, whoResults.isFetching, 1)
		: undefined;
	const whereStatus = touched.where
		? status(where.trim(), whereQuery, whereResults.isFetching, 2)
		: undefined;

	// A listing, an establishment or a practitioner: straight to its page.
	// Each choice counts its kind only (`listing`, `practitioner`…: the prefix of its id).
	const chooseWho = (option: BookletComboOption) => {
		countSuggestion(option.id);
		if (option.href) router.push(option.href);
	};
	// A place fills "Où ?": the search is the next step.
	const chooseWhere = (option: BookletComboOption) => {
		countSuggestion(option.id);
		const chosen = /^place:(\d+)$/.exec(option.id);
		setPlaceId(chosen ? Number(chosen[1]) : undefined);
		document
			.getElementById(formId)
			?.querySelector<HTMLButtonElement>('button[type="submit"]')
			?.focus();
	};

	return (
		<BookletSearchFrame
			formId={formId}
			action={getPathname({ href: "/recherche", locale })}
			label={t("label")}
			submitLabel={t("submit")}
			landmark={landmark}
			compact={compact}
			hero={hero}
			single={fixedWho !== undefined}
			footer={
				landmark ? (
					<NearMeButton
						formId={formId}
						slotId={nearMeSlotId(idPrefix)}
						className={`${buttonClass("quiet")} text-meta`}
						labels={{
							nearMe: tForm("nearMe"),
							locating: tForm("locating"),
							geoDenied: tForm("geoDenied"),
							geoUnavailable: tForm("geoUnavailable"),
						}}
					/>
				) : null
			}
		>
			{fixedWho !== undefined ? null : (
				<BookletComboField
					id={`${idPrefix}-quoi`}
					name="quoi"
					label={t("who")}
					hint={t("whoHint")}
					icon="search"
					defaultValue={defaultWho}
					sections={whoSections}
					onInputChange={(value) => {
						setWho(value);
						setTouched((current) => (current.who ? current : { ...current, who: true }));
					}}
					onChoose={chooseWho}
					emptyStatus={whoStatus}
				/>
			)}
			<BookletComboField
				id={`${idPrefix}-ou`}
				name="ou"
				label={t("where")}
				hint={t("whereHint")}
				icon="place"
				defaultValue={defaultWhere}
				autoComplete="address-level2"
				sections={whereSections}
				onInputChange={(value) => {
					setWhere(value);
					setTouched((current) => (current.where ? current : { ...current, where: true }));
				}}
				onChoose={chooseWhere}
				emptyStatus={whereStatus}
			/>
			{fixedWho !== undefined ? (
				<input type="hidden" name="quoi" value={fixedWho} />
			) : (
				<BookletSelectField
					id={`${idPrefix}-pays`}
					name="pays"
					label={t("market")}
					defaultValue={marketSegment(market)}
					options={MARKET_COUNTRIES.map((country) => ({
						value: marketSegment(country),
						label: t(`markets.${country}`),
					}))}
					onChange={(value) => setMarket(marketOfSegment(value) ?? marketOf(locale))}
					afterSlotId={nearMeSlotId(idPrefix)}
				/>
			)}
			{placeId ? <input type="hidden" name="lieu" value={placeId} /> : null}
			{onlyNewPatients ? <input type="hidden" name="nouveaux" value="1" /> : null}
			{/* Filled by the "near me" action. */}
			<input type="hidden" data-near-me="" />
		</BookletSearchFrame>
	);
}
