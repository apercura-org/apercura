import { withoutTrunkZero } from "@apercura/core";
import type {
	DesignatedPharmacy,
	DutyGuide,
	DutySource,
	EmergencyNumber,
	ResolvedChannel,
} from "@apercura/core/duty";
import { PhoneIcon } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { PageSection } from "~/components/page-frame";
import { CATALOG_LANGUAGES } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import type { PlaceText } from "~/lib/places";
import { formatPhone } from "~/lib/practitioner-view";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/*
 * What a guide page of on-duty pharmacies prints from the registry of official channels
 * (`@apercura/core/duty`, `DUTY_INFO`): who to ask (the channels, each with its official source
 * and the day it was checked), the pharmacies an authority designates, the rules of the night and
 * the emergency numbers. Server-rendered, no JavaScript: a number is a `tel:` link, a website a
 * plain link, each a 44 px target.
 */

/** A translator of keys built at run time (`DutyMarkets.<CC>.channels.<key>.label`). */
export type MarketTexts = {
	(key: string, values?: Record<string, string | number>): string;
	has(key: string): boolean;
};

/** The texts of the market's own channels, notes and numbers (`DutyMarkets`). */
export async function marketTexts(locale: Locale): Promise<MarketTexts> {
	return euphonic(
		await getTranslations({ locale, namespace: "DutyMarkets" }),
		locale,
	) as unknown as MarketTexts;
}

/** A channel's name in a sentence: its label, with its number when the label does not say it. */
export function channelName(
	tm: MarketTexts,
	country: string,
	channel: ResolvedChannel,
	withNumber: (label: string, number: string) => string,
): string {
	const label = tm(`${country}.channels.${channel.key}.label`, { name: channel.name ?? "" });
	return channel.number && !label.includes(channel.number)
		? withNumber(label, channel.number)
		: label;
}

/** The host a link opens, as a reader recognises it (`3237.fr`, `aponet.de`). */
export function hostOf(url: string): string {
	return new URL(url).hostname.replace(/^www\./, "");
}

/** A channel's website in the page's language, where it has one per language (Belgium's). */
export function urlFor(channel: ResolvedChannel, locale: Locale): string | undefined {
	return channel.urlByLanguage?.[CATALOG_LANGUAGES[locale]] ?? channel.url;
}

/** "Source: <publisher>, checked <date>", the publisher linked to the official page. */
async function SourceLine({ locale, sources }: { locale: Locale; sources: readonly DutySource[] }) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
	const unique = [...new Map(sources.map((source) => [source.url, source])).values()];
	return (
		<p className="flex flex-col text-meta text-ink-muted">
			{unique.map((source) => (
				<span key={source.url}>
					{t.rich("source", {
						date: date.format(new Date(`${source.checked}T00:00:00Z`)),
						publisher: source.publisher,
						link: (chunks) => (
							<a
								href={source.url}
								className="text-ink-muted underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
							>
								{chunks}
								<span className="sr-only"> ({tSite("externalLink")})</span>
							</a>
						),
					})}
				</span>
			))}
		</p>
	);
}

/** One channel: its name, what it gives and costs, how to reach it, and its source. */
async function ChannelItem({
	locale,
	country,
	channel,
}: {
	locale: Locale;
	country: string;
	channel: ResolvedChannel;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	const base = `${country}.channels.${channel.key}`;
	const text = (part: "detail" | "price" | "coverage") =>
		tm.has(`${base}.${part}`) ? tm(`${base}.${part}`, { name: channel.name ?? "" }) : null;
	const detail = text("detail");
	const price = text("price");
	const coverage = channel.unconfirmed ? text("coverage") : null;
	const url = urlFor(channel, locale);
	const dial = channel.dial;
	return (
		<li className={`${rhythm.group} max-w-[65ch]`}>
			<h3 className="type-subtitle text-ink">
				{tm(`${base}.label`, { name: channel.name ?? "" })}
			</h3>
			{detail ? <p className="text-body text-ink">{detail}</p> : null}
			{price ? (
				<p className="text-body text-ink">
					<span className="font-semibold">{t("price")}</span> {price}
				</p>
			) : null}
			{coverage ? <p className="text-body text-ink">{coverage}</p> : null}
			{dial || url ? (
				<p className="flex flex-wrap gap-x-6">
					{dial && channel.number ? (
						<a
							href={`${channel.kind === "sms" ? "sms" : "tel"}:${dial}`}
							className={`link ${standaloneLink} tabular font-semibold`}
						>
							{channel.kind === "sms" ? null : (
								<PhoneIcon className="me-2 inline size-[1.1em] align-[-0.15em]" />
							)}
							{t(channel.kind === "sms" ? "text" : "call", { number: channel.number })}
						</a>
					) : null}
					{url ? (
						<a href={url} className={`link ${standaloneLink}`}>
							{t("open", { site: hostOf(url) })}
						</a>
					) : null}
				</p>
			) : null}
			<SourceLine locale={locale} sources={channel.sources} />
		</li>
	);
}

/** The channels, each a list item under its heading. */
async function ChannelList({
	locale,
	country,
	channels,
	labelledBy,
}: {
	locale: Locale;
	country: string;
	channels: readonly ResolvedChannel[];
	labelledBy: string;
}) {
	return (
		<ul aria-labelledby={labelledBy} className={rhythm.blocks}>
			{channels.map((channel) => (
				<ChannelItem key={channel.id} locale={locale} country={country} channel={channel} />
			))}
		</ul>
	);
}

/** The pharmacies an authority designates, with their address and phone. */
async function DesignatedList({
	locale,
	country,
	pharmacies,
}: {
	locale: Locale;
	country: string;
	pharmacies: readonly DesignatedPharmacy[];
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	return (
		<ul aria-labelledby="designated-heading" className={rhythm.blocks}>
			{pharmacies.map((pharmacy) => (
				<li
					key={`${pharmacy.name}-${pharmacy.town}-${pharmacy.address ?? ""}`}
					className={`${rhythm.group} max-w-[65ch]`}
				>
					<h3 className="type-subtitle text-ink">{pharmacy.name}</h3>
					<p className="text-body text-ink">
						{[pharmacy.address, pharmacy.town].filter(Boolean).join(", ")}
					</p>
					{pharmacy.hours && tm.has(`${country}.designated.${pharmacy.hours}`) ? (
						<p className="text-body text-ink">{tm(`${country}.designated.${pharmacy.hours}`)}</p>
					) : null}
					{pharmacy.phone ? (
						<p>
							<a
								href={`tel:${withoutTrunkZero(pharmacy.phone)}`}
								className={`link ${standaloneLink} tabular font-semibold`}
							>
								<PhoneIcon className="me-2 inline size-[1.1em] align-[-0.15em]" />
								{t("call", { number: formatPhone(pharmacy.phone) })}
							</a>
						</p>
					) : null}
					<SourceLine locale={locale} sources={pharmacy.sources} />
				</li>
			))}
		</ul>
	);
}

/** The numbers to call, each a `tel:` link where it is dialled. */
async function EmergencyList({
	locale,
	country,
	numbers,
}: {
	locale: Locale;
	country: string;
	numbers: readonly EmergencyNumber[];
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	return (
		<ul aria-labelledby="emergency-heading" className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
			{numbers.map((entry) => (
				<li key={entry.number} className="flex flex-col">
					{entry.dial ? (
						<a
							href={`tel:${entry.dial}`}
							className={`link ${standaloneLink} type-subtitle tabular`}
						>
							{entry.number}
						</a>
					) : (
						<span className={`${standaloneLink} type-subtitle tabular text-ink`}>
							{entry.number}
						</span>
					)}
					<span className="text-body text-ink">{t(`emergency.${entry.label}`)}</span>
					{entry.detail && tm.has(`${country}.emergency.${entry.detail}`) ? (
						<span className="text-meta text-ink-muted">
							{tm(`${country}.emergency.${entry.detail}`)}
						</span>
					) : null}
				</li>
			))}
		</ul>
	);
}

/**
 * The guide's sections in the order a reader needs them: how duty works (a market's hub), who
 * to ask, the local services (a hub of a market without place pages), the designated pharmacies,
 * the place's own pharmacies (`pharmacies`), the rules of the night, the emergency numbers.
 */
export async function DutyGuideSections({
	locale,
	country,
	guide,
	place,
	hub = false,
	localChannels = [],
	pharmacies,
}: {
	locale: Locale;
	country: string;
	guide: DutyGuide;
	/** The area in the page's sentences; null on a market's hub. */
	place: PlaceText | null;
	/** A market's hub: how duty works first. */
	hub?: boolean;
	/** On a hub: the channels of the market's areas, which no place page prints. */
	localChannels?: readonly ResolvedChannel[];
	pharmacies?: ReactNode;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	const notes = guide.notes.filter((note) => tm.has(`${country}.notes.${note.key}`));
	const channelsIntro =
		place !== null && !guide.hasAreaEntry ? t("channelsMarketIntro", place) : t("channelsIntro");
	return (
		<>
			{hub ? (
				<PageSection id="system-heading" title={t("systemHeading")}>
					<div className={`${rhythm.group} max-w-[65ch]`}>
						<p className="text-body text-ink">{tm(`${country}.system`)}</p>
						<SourceLine locale={locale} sources={guide.info.systemSources} />
					</div>
				</PageSection>
			) : null}

			{guide.channels.length > 0 ? (
				<PageSection id="channels-heading" title={t("channelsHeading")} intro={channelsIntro}>
					<ChannelList
						locale={locale}
						country={country}
						channels={guide.channels}
						labelledBy="channels-heading"
					/>
				</PageSection>
			) : null}

			{localChannels.length > 0 ? (
				<PageSection id="local-heading" title={t("localHeading")} intro={t("localIntro")}>
					<ChannelList
						locale={locale}
						country={country}
						channels={localChannels}
						labelledBy="local-heading"
					/>
				</PageSection>
			) : null}

			{guide.designated.length > 0 ? (
				<PageSection
					id="designated-heading"
					title={t("designatedHeading")}
					intro={t("designatedIntro")}
				>
					<DesignatedList locale={locale} country={country} pharmacies={guide.designated} />
				</PageSection>
			) : null}

			{pharmacies}

			<PageSection id="night-heading" title={t("nightHeading")}>
				<div className={`${rhythm.blocks} max-w-[65ch]`}>
					{notes.map((note) => (
						<div key={note.key} className={rhythm.group}>
							<p className="text-body text-ink">{tm(`${country}.notes.${note.key}`)}</p>
							<SourceLine locale={locale} sources={note.sources} />
						</div>
					))}
					<p className="text-body text-ink">{t("callFirst")}</p>
				</div>
			</PageSection>

			<PageSection id="emergency-heading" title={t("emergencyHeading")} intro={t("emergencyIntro")}>
				<EmergencyList locale={locale} country={country} numbers={guide.emergency} />
				<SourceLine locale={locale} sources={guide.emergency.flatMap((entry) => entry.sources)} />
			</PageSection>
		</>
	);
}
