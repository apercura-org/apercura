import {
	type AnnouncementInline,
	announcementDates,
	parseAnnouncementBody,
} from "@apercura/core/announcements";
import { ArrowOutIcon, Notice } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { civilDateText } from "~/lib/schedule-text";
import type { ShownAnnouncement } from "~/server/announcements/read";

/*
 * A practitioner's announcements, shared by the public page (a Server Component, no client
 * JavaScript) and the editor's preview (a Client Component): both print exactly the same block.
 * Synchronous on purpose, so they render in both worlds with next-intl's hooks.
 *
 * Their text is the owner's: React escapes every character of it, and the body's little Markdown
 * comes as a tree of plain strings (`@apercura/core/announcements`), never as HTML.
 */

export type AnnouncementView = Pick<
	ShownAnnouncement,
	"kind" | "title" | "body" | "startsOn" | "endsOn"
> & { id: number | string };

/** One piece of a line: text, bold text, or a link that says when it leaves Apercura. */
function Piece({ piece, externalLabel }: { piece: AnnouncementInline; externalLabel: string }) {
	if (piece.type === "strong") return <strong className="font-semibold">{piece.text}</strong>;
	if (piece.type === "text") return <>{piece.text}</>;
	const external = !piece.href.startsWith("/");
	return (
		<a
			href={piece.href}
			className="link"
			// Written by the page's owner: no endorsement passed on, nothing about the reader sent.
			rel={external ? "ugc nofollow noopener noreferrer" : "ugc nofollow"}
		>
			{piece.text}
			{external ? (
				<>
					<ArrowOutIcon className="ms-1 inline size-[0.85em] align-[-0.05em]" />
					<span className="sr-only"> ({externalLabel})</span>
				</>
			) : null}
		</a>
	);
}

/** An announcement's body: its paragraphs, their line breaks, bold text and links. */
export function AnnouncementBody({ body }: { body: string }) {
	const t = useTranslations("Announcements.public");
	return (
		<div className="flex max-w-[65ch] flex-col gap-2">
			{parseAnnouncementBody(body).map((paragraph, index) => (
				// The text's own order: index keys are stable here.
				// biome-ignore lint/suspicious/noArrayIndexKey: static text split
				<p key={index}>
					{paragraph.map((line, lineIndex) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static text split
						<span key={lineIndex}>
							{lineIndex > 0 ? <br /> : null}
							{line.map((piece, pieceIndex) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static text split
								<Piece key={pieceIndex} piece={piece} externalLabel={t("external")} />
							))}
						</span>
					))}
				</p>
			))}
		</div>
	);
}

/** The dates worth printing beside an announcement, or null (`announcementDates`). */
function useDatesLine() {
	const t = useTranslations("Announcements.public");
	const locale = useLocale();
	return (announcement: AnnouncementView): string | null => {
		const dates = announcementDates(announcement);
		const end = civilDateText(announcement.endsOn, locale);
		if (dates === "until") return t("until", { end });
		if (dates !== "period") return null;
		return announcement.startsOn === announcement.endsOn
			? t("day", { day: end })
			: t("period", {
					start: civilDateText(
						announcement.startsOn,
						locale,
						announcement.startsOn.slice(0, 4) !== announcement.endsOn.slice(0, 4),
					),
					end,
				});
	};
}

/** The urgent ones, above everything else on the page: a banner each, then how to report them. */
export function AnnouncementBanner({
	announcements,
	reportHref,
	className,
}: {
	announcements: readonly AnnouncementView[];
	/** The page's report form; none in the editor's preview. */
	reportHref: string | null;
	className?: string;
}) {
	const t = useTranslations("Announcements.public");
	const datesOf = useDatesLine();
	if (announcements.length === 0) return null;
	return (
		<div className={className}>
			<ul aria-label={t("urgentLabel")} className="flex flex-col gap-3">
				{announcements.map((announcement) => {
					const dates = datesOf(announcement);
					return (
						<li key={announcement.id}>
							<Notice tone="error" role="none" title={announcement.title}>
								<div className="flex flex-col gap-2">
									{dates ? <p>{dates}</p> : null}
									<AnnouncementBody body={announcement.body} />
								</div>
							</Notice>
						</li>
					);
				})}
			</ul>
			{reportHref ? (
				<p className="mt-2 text-meta">
					<a href={reportHref} className="link-muted">
						{t("report")}
					</a>
				</p>
			) : null}
		</div>
	);
}

/**
 * "Information from the practice": the other announcements, pinned first, under a heading of
 * their own, with the owner's responsibility for them and the way to report one.
 */
export function AnnouncementsSection({
	announcements,
	headingId,
	reportHref,
	headingClassName,
	level = 2,
}: {
	announcements: readonly AnnouncementView[];
	headingId: string;
	reportHref: string | null;
	headingClassName: string;
	/** The heading's level: 2 on the page, deeper in the editor's preview. */
	level?: 2 | 3 | 4;
}) {
	const t = useTranslations("Announcements.public");
	const datesOf = useDatesLine();
	if (announcements.length === 0) return null;
	const Heading = `h${level}` as const;
	const Title = `h${level + 1}` as "h3" | "h4" | "h5";
	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-4">
			<Heading id={headingId} className={headingClassName}>
				{t("heading")}
			</Heading>
			<ul className="flex flex-col gap-6">
				{announcements.map((announcement) => {
					const dates = datesOf(announcement);
					return (
						<li key={announcement.id} className="flex flex-col gap-1 text-body text-ink">
							<Title className="type-subtitle text-ink">{announcement.title}</Title>
							{dates ? <p className="text-meta text-ink-muted">{dates}</p> : null}
							<AnnouncementBody body={announcement.body} />
						</li>
					);
				})}
			</ul>
			<p className="text-meta text-ink-muted">
				{t("byOwner")}
				{reportHref ? (
					<>
						{" "}
						<a href={reportHref} className="link-muted">
							{t("report")}
						</a>
					</>
				) : null}
			</p>
		</section>
	);
}
