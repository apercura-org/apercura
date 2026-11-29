import { Badge } from "@apercura/ui";
import type { ReactNode } from "react";
import { TextLink } from "~/components/text-link";
import { rhythm, sectionTitle } from "~/lib/rhythm";

/** Text of one section of an institutional page, as stored in the messages. */
export type ProseContent = {
	heading: string;
	/** Paragraphs, in order. */
	body?: string[];
	/** A list printed after the paragraphs. */
	list?: string[];
};

/**
 * What an institutional page prints under its lead: for drafts, a mark saying what is still to
 * be completed, and a short line on what the `{{…}}` placeholders mean.
 */
export function InstitutionalMeta({
	mark,
	note,
}: {
	/** e.g. "Draft: to be completed before launch". */
	mark?: string;
	note?: string | null;
}) {
	if (!mark && !note) return null;
	return (
		<>
			{mark ? (
				<p>
					<Badge tone="ink">{mark}</Badge>
				</p>
			) : null}
			{note ? <p className="max-w-[65ch] text-meta text-ink-muted">{note}</p> : null}
		</>
	);
}

/**
 * One section of an institutional page: its heading, its paragraphs and its list, then what it
 * prints after them (facts, a table, a link). One column, set apart by whitespace, no rule.
 */
export function ProseSection({
	id,
	content,
	children,
	aside,
}: {
	id: string;
	content: ProseContent;
	/** Facts printed after the paragraphs (field list, table, link…). */
	children?: ReactNode;
	/** Extra content under the heading. */
	aside?: ReactNode;
}) {
	const headingId = `${id}-heading`;
	return (
		<section
			id={id}
			aria-labelledby={headingId}
			className={`${rhythm.section} min-w-0 scroll-mt-6`}
		>
			<div className={rhythm.group}>
				<h2 id={headingId} className={sectionTitle}>
					{content.heading}
				</h2>
				{aside}
			</div>
			{content.body?.map((paragraph) => (
				<p key={paragraph} className="max-w-[65ch] text-body text-ink">
					{paragraph}
				</p>
			))}
			{content.list && content.list.length > 0 ? (
				<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
					{content.list.map((item) => (
						<li key={item}>{item}</li>
					))}
				</ul>
			) : null}
			{children}
		</section>
	);
}

/** A link to another site, with its mark and its screen-reader suffix ("opens another site"). */
export function ExternalLink({
	href,
	children,
	externalLabel,
	className,
	lang,
}: {
	href: string;
	children: ReactNode;
	externalLabel: string;
	className?: string;
	lang?: string;
}) {
	return (
		<TextLink
			href={href}
			rel="noopener noreferrer"
			externalLabel={externalLabel}
			className={className}
			lang={lang}
		>
			{children}
		</TextLink>
	);
}

/**
 * A fact of the legal pages (publisher, host, contacts) as configured, or its `{{…}}`
 * placeholder while it is unknown, printed as such (see lib/legal). Email addresses link.
 */
export function LegalFactValue({
	fact,
	email = false,
}: {
	fact: { value: string; missing: boolean };
	email?: boolean;
}) {
	if (fact.missing) {
		return (
			<span data-legal-placeholder="" className="break-all text-ink-muted">
				{fact.value}
			</span>
		);
	}
	return email ? (
		<a href={`mailto:${fact.value}`} className="link">
			{fact.value}
		</a>
	) : (
		fact.value
	);
}
