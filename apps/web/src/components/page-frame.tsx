import type { ReactNode } from "react";
import { rhythm, sectionTitle } from "~/lib/rhythm";

/**
 * The frame of a page's content, the same on every page: one column on the one ground, the
 * trail, the page title and its lead, then the page's sections on the page rhythm. No band, no
 * rule: whitespace and type set the opening apart from what follows.
 */
export function PageFrame({
	trail,
	title,
	titleLang,
	lead,
	leadLang,
	meta,
	head,
	children,
}: {
	/** The breadcrumb trail, above the title. */
	trail?: ReactNode;
	/** The page's title, its one `h1`. */
	title?: ReactNode;
	/** The title's language, when it is not the page's (a French guide on an English page). */
	titleLang?: string;
	/** One factual sentence under the title. */
	lead?: ReactNode;
	leadLang?: string;
	/** Further short lines under the lead: what a list covers, a guide's dates, a draft mark. */
	meta?: ReactNode;
	/** The opening of a page whose title is drawn as its own (an establishment's stamp), in place of `title`. */
	head?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className={`${rhythm.column} ${rhythm.page} ${rhythm.sections}`}>
			<div className={rhythm.blocks}>
				{trail}
				{head ?? (
					<div className={rhythm.group}>
						<h1 lang={titleLang} className="max-w-[26ch] type-headline text-ink">
							{title}
						</h1>
						{lead ? (
							<p lang={leadLang} className="max-w-[60ch] break-words text-lead text-ink">
								{lead}
							</p>
						) : null}
						{meta}
					</div>
				)}
			</div>
			{children}
		</div>
	);
}

/**
 * A section of a page: its heading and, under it, one line that says what follows, then its
 * content. Named by its heading.
 */
export function PageSection({
	id,
	title,
	intro,
	children,
	className,
}: {
	/** The heading's id, which names the section. */
	id: string;
	title: ReactNode;
	intro?: ReactNode;
	children?: ReactNode;
	className?: string;
}) {
	return (
		<section
			aria-labelledby={id}
			className={`${rhythm.section} min-w-0${className ? ` ${className}` : ""}`}
		>
			<div className={rhythm.group}>
				<h2 id={id} className={sectionTitle}>
					{title}
				</h2>
				{intro ? <p className="max-w-[65ch] text-body text-ink">{intro}</p> : null}
			</div>
			{children}
		</section>
	);
}
