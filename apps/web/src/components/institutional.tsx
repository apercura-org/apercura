import { Badge, FieldRow, linkStyles } from "@apercura/ui";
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
 * The opening of an institutional page: title, a short lead and, for drafts, a printed mark
 * saying what is still to be completed. On the page's one ground, no rule under it.
 */
export function InstitutionalCover({
	title,
	lead,
	mark,
	note,
}: {
	title: string;
	lead: string;
	/** e.g. "Draft: to be completed before launch". */
	mark?: string;
	/** A short line under the lead, e.g. what the `{{…}}` placeholders mean. */
	note?: string | null;
}) {
	return (
		<div className={rhythm.column}>
			<div className="flex flex-col gap-4 pt-10 lg:pt-14">
				{mark ? (
					<p>
						<Badge tone="ink">{mark}</Badge>
					</p>
				) : null}
				<h1 className="max-w-[22ch] type-headline">{title}</h1>
				<p className="max-w-[60ch] text-lead text-ink">{lead}</p>
				{note ? <p className="max-w-[65ch] text-meta text-ink-muted">{note}</p> : null}
			</div>
		</div>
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
		<a href={`mailto:${fact.value}`} className={linkStyles()}>
			{fact.value}
		</a>
	) : (
		fact.value
	);
}

/** A field row whose value is a legal fact (see LegalFactValue). */
export function LegalFactRow({
	label,
	fact,
	email,
	emptyLabel,
}: {
	label: string;
	fact: { value: string; missing: boolean };
	email?: boolean;
	emptyLabel: string;
}) {
	return (
		<FieldRow
			label={label}
			value={<LegalFactValue fact={fact} email={email} />}
			emptyLabel={emptyLabel}
		/>
	);
}
