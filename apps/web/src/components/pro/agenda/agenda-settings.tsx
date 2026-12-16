"use client";

import { Button, Notice, SkeletonText } from "@apercura/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, useState } from "react";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { VideoTypes } from "../teleconsultation/video-types";
import { BookingRules } from "./settings/booking-rules";
import { CalendarSyncSettings } from "./settings/calendar-sync-settings";
import { ExceptionsEditor } from "./settings/exceptions-editor";
import { FeedSettings } from "./settings/feed-settings";
import { Gate } from "./settings/gate";
import { PlacesList } from "./settings/places-list";
import { RoundsSettings } from "./settings/rounds-settings";
import { RulesEditor } from "./settings/rules-editor";
import { type Calendar, type Overview, SettingsSection } from "./settings/settings-shared";
import { SmsSettings } from "./settings/sms-settings";
import { TypesEditor } from "./settings/types-editor";

/** What the section about the practitioner's own calendar needs to know of this server. */
type CalendarSyncOptions = Pick<
	ComponentProps<typeof CalendarSyncSettings>,
	"providers" | "accountReturn"
>;

/**
 * The booking settings (owners): places with their time zone, appointment types from the
 * specialty's presets, weekly hours, closures and extra openings, the booking rules, the
 * private calendar feed, the practitioner's own calendar, the reminders by text message, and the
 * single "open online booking" action with what it still needs.
 */
export function AgendaSettings({
	organizationId,
	calendarId,
	calendarSync,
	sms,
	homeRounds,
	teleconsultation,
}: {
	organizationId: string;
	/** A structure's own page for one of the agendas it runs: that agenda only. */
	calendarId?: string | undefined;
	/** Set when the practitioner's own calendar can be linked (FEATURE_CALENDAR_SYNC). */
	calendarSync: CalendarSyncOptions | null;
	/** Whether reminders can be sent by text message (FEATURE_SMS). */
	sms: boolean;
	/** Whether travel times may come from the distance (FEATURE_HOME_ROUNDS). */
	homeRounds: boolean;
	/** Whether appointments may be held by video (FEATURE_TELECONSULTATION). */
	teleconsultation: boolean;
}) {
	const t = useTranslations("Agenda.settings");
	const tSms = useTranslations("Sms.settings");
	const tRounds = useTranslations("HomeRounds.settings");
	const tCommon = useTranslations("Agenda.common");
	const tVideo = useTranslations("Teleconsultation.settings");
	const locale = useLocale();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const overview = useQuery(
		trpc.calendar.overview.queryOptions({ organizationId, locale, calendarId }),
	);
	const [selected, setSelected] = useState<string | null>(
		calendarSync?.accountReturn?.calendarId ?? null,
	);

	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: trpc.calendar.pathKey() }),
			queryClient.invalidateQueries({ queryKey: trpc.agenda.pathKey() }),
		]);

	if (overview.isPending) {
		return <SkeletonText lines={6} label={t("title")} />;
	}
	if (overview.isError) {
		return (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void overview.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	const data = overview.data;
	const calendar = data.calendars.find((item) => item.id === selected) ?? data.calendars[0] ?? null;
	const siteOf = (siteId: number) => data.sites.find((site) => site.siteId === siteId);

	const index = [
		["settings-places", t("places.heading")],
		...(calendar
			? [
					["settings-gate", t("gate.heading")],
					["settings-types", t("types.heading")],
					...(teleconsultation ? [["settings-video", tVideo("heading")] as const] : []),
					["settings-rules", t("rules.heading")],
					["settings-exceptions", t("exceptions.heading")],
					["settings-booking", t("booking.heading")],
					...(homeRounds ? [["settings-rounds", tRounds("heading")] as const] : []),
					["settings-feed", t("feed.heading")],
					...(calendarSync ? [["settings-sync", t("sync.heading")] as const] : []),
					...(sms ? [["settings-sms", tSms("heading")] as const] : []),
				]
			: []),
	] as const;

	return (
		<div className="grid gap-10 min-[90rem]:grid-cols-[11rem_minmax(0,1fr)]">
			{/*
			 * Beside the pro area's navigation, a column of its own from 1440 px only, level with the
			 * first section (both start at the top of the grid's row); narrower, a row of links above.
			 */}
			<nav
				aria-labelledby="settings-index"
				className="min-[90rem]:sticky min-[90rem]:top-6 min-[90rem]:self-start"
			>
				<h2 id="settings-index" className="type-caption pb-1 text-ink">
					{t("index")}
				</h2>
				<ul className="flex flex-wrap gap-x-5 min-[90rem]:flex-col">
					{index.map(([id, label]) => (
						<li key={id}>
							<a href={`#${id}`} className="link inline-flex min-h-11 items-center text-meta">
								{label}
							</a>
						</li>
					))}
				</ul>
			</nav>
			<div className="flex min-w-0 flex-col gap-12 lg:gap-16">
				<SettingsSection id="settings-places" title={t("places.heading")} lead={t("places.lead")}>
					<PlacesList
						organizationId={organizationId}
						data={data}
						current={calendar}
						onSelect={setSelected}
						onCreated={refresh}
					/>
				</SettingsSection>

				{calendar ? (
					<CalendarSettings
						key={calendar.id}
						organizationId={organizationId}
						calendar={calendar}
						placeLabel={siteOf(calendar.siteId)?.name ?? tCommon("placeLabel")}
						requirements={data.requirements}
						waitlistOffered={data.waitlistOffered}
						patientMessagesOffered={data.patientMessagesOffered}
						calendarSync={calendarSync}
						sms={sms}
						homeRounds={homeRounds}
						teleconsultation={teleconsultation}
						hosted={calendarId !== undefined}
						onChanged={refresh}
					/>
				) : null}
			</div>
		</div>
	);
}

/** The settings of one place's calendar, section by section, then the access log's link. */
function CalendarSettings({
	organizationId,
	calendar,
	placeLabel,
	requirements,
	waitlistOffered,
	patientMessagesOffered,
	calendarSync,
	sms,
	homeRounds,
	teleconsultation,
	hosted,
	onChanged,
}: {
	organizationId: string;
	calendar: Calendar;
	placeLabel: string;
	requirements: Overview["requirements"];
	waitlistOffered: boolean;
	patientMessagesOffered: boolean;
	calendarSync: CalendarSyncOptions | null;
	sms: boolean;
	homeRounds: boolean;
	teleconsultation: boolean;
	/** Run by a structure: the page's own facts are the practitioner's to state. */
	hosted: boolean;
	onChanged: () => Promise<unknown>;
}) {
	const t = useTranslations("Agenda.settings");
	const tSms = useTranslations("Sms.settings");
	const tRounds = useTranslations("HomeRounds.settings");
	const tVideo = useTranslations("Teleconsultation.settings");
	const editor = { organizationId, calendar, onChanged };
	return (
		<div className="flex flex-col gap-12 lg:gap-16">
			<p className="type-subtitle text-ink">
				{placeLabel} · <span className="font-normal tabular">{calendar.timeZone}</span>
			</p>
			<Gate {...editor} requirements={requirements} ownPage={!hosted} />
			<SettingsSection id="settings-types" title={t("types.heading")} lead={t("types.lead")}>
				<TypesEditor {...editor} />
			</SettingsSection>
			{teleconsultation ? (
				<SettingsSection id="settings-video" title={tVideo("heading")} lead={tVideo("lead")}>
					<VideoTypes {...editor} />
				</SettingsSection>
			) : null}
			<SettingsSection id="settings-rules" title={t("rules.heading")} lead={t("rules.lead")}>
				<RulesEditor {...editor} />
			</SettingsSection>
			<SettingsSection
				id="settings-exceptions"
				title={t("exceptions.heading")}
				lead={t("exceptions.lead")}
			>
				<ExceptionsEditor {...editor} />
			</SettingsSection>
			<SettingsSection id="settings-booking" title={t("booking.heading")}>
				<BookingRules
					{...editor}
					waitlistOffered={waitlistOffered}
					patientMessagesOffered={patientMessagesOffered}
				/>
			</SettingsSection>
			{homeRounds ? (
				<SettingsSection id="settings-rounds" title={tRounds("heading")} lead={tRounds("lead")}>
					<RoundsSettings {...editor} />
				</SettingsSection>
			) : null}
			<SettingsSection id="settings-feed" title={t("feed.heading")} lead={t("feed.lead")}>
				<FeedSettings {...editor} />
			</SettingsSection>
			{calendarSync ? (
				<SettingsSection id="settings-sync" title={t("sync.heading")} lead={t("sync.lead")}>
					<CalendarSyncSettings {...editor} {...calendarSync} />
				</SettingsSection>
			) : null}
			{sms ? (
				<SettingsSection id="settings-sms" title={tSms("heading")} lead={tSms("lead")}>
					<SmsSettings organizationId={organizationId} />
				</SettingsSection>
			) : null}
			<p>
				<Link
					href={
						hosted
							? {
									pathname: "/pro/structures/[id]/agendas/journal",
									params: { id: organizationId },
								}
							: PRO_ROUTES.accessLog
					}
					className="link inline-flex min-h-11 items-center"
				>
					{t("logLink")}
				</Link>
			</p>
		</div>
	);
}
